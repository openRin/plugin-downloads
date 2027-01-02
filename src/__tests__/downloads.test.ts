import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { RinD1Database, RinD1PreparedStatement } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import { jsx, renderNode } from "@openrin/jsx";
import {
  PROSE_EMBEDS_EXTRAS_KEY,
  type SsrPageDefinition,
  type SsrProseEmbedProvider,
} from "@openrin/plugin-kernel/ssr";
import type { ServerEnv } from "@openrin/server";
import { AppError } from "@openrin/server/errors";
import manifest from "../../rin.plugin.json" with { type: "json" };
import { downloadsAdminPlugin } from "../admin.ts";
import { bindDownloadCard, hydrateDownloadStats, sendDownloadHit } from "../island.ts";
import { buildDownloadsHref, matchDownloadsPath } from "../lib/paths.ts";
import { PROVIDER_ICON_DEFS, PROVIDER_LUCIDE_ICONS } from "../lib/provider-icons.ts";
import {
  DOWNLOAD_PROVIDERS,
  type DownloadProvider,
  detectDownloadProvider,
  getProviderMeta,
} from "../lib/providers.ts";
import {
  DOWNLOADS_CACHE_SCOPE,
  DOWNLOADS_EXTRAS_KEY,
  isValidHttpUrl,
  MAX_MIRROR_PAGES,
  PUBLIC_PAGE_SIZE,
  parseMirrorsJson,
} from "../lib/types.ts";
import { DOWNLOADS_MIGRATIONS, ensureDownloadsTables } from "../migrations.ts";
import { DOWNLOADS_MCP_TOOLS } from "../server/mcp-tools.ts";
import { findRelatedEntriesForDownloads } from "../server/related-entries.ts";
import {
  createDownload,
  deleteDownload,
  getDownloadById,
  incrementDownloadCount,
  listDownloads,
  toggleDownloadStatus,
  updateDownload,
} from "../server/repository.ts";
import { createDownloadsAdminRoutes } from "../server/routes-admin.ts";
import { createDownloadsPublicRoutes } from "../server/routes-public.ts";
import { downloadsServerPlugin } from "../server.ts";
import { renderDownloadCard } from "../ssr/download-card.tsx";
import {
  buildDownloadsMirrorPaths,
  downloadsSsrPlugin,
  type MirrorableSsrPageDefinition,
} from "../ssr.tsx";

function createSqliteD1(): { db: RinD1Database; raw: Database } {
  const raw = new Database(":memory:");

  const makeStmt = (sql: string, params: unknown[] = []): RinD1PreparedStatement => {
    const stmt = {
      bind(...nextParams: unknown[]) {
        return makeStmt(sql, nextParams);
      },
      async first<T = Record<string, unknown>>() {
        const prepared = raw.query(sql);
        const row = prepared.get(...(params as never[])) as T | null | undefined;
        return row ?? null;
      },
      async all<T = Record<string, unknown>>() {
        const prepared = raw.query(sql);
        const isWrite = /^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql) && !/\bRETURNING\b/i.test(sql);
        if (isWrite) {
          const info = prepared.run(...(params as never[]));
          return { results: [] as T[], success: true, meta: { changes: info.changes } };
        }
        const results = prepared.all(...(params as never[])) as T[];
        return { results, success: true, meta: {} };
      },
      async run() {
        const prepared = raw.query(sql);
        const isReturning = /\bRETURNING\b/i.test(sql);
        if (isReturning) {
          const results = prepared.all(...(params as never[]));
          return { results, success: true, meta: { changes: results.length } };
        }
        const info = prepared.run(...(params as never[]));
        return { results: [], success: true, meta: { changes: info.changes } };
      },
    };
    return stmt as unknown as RinD1PreparedStatement;
  };

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    async batch(statements: RinD1PreparedStatement[]) {
      const results = [];
      for (const s of statements) {
        results.push(await s.all());
      }
      return results;
    },
    async exec(sql: string) {
      raw.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as RinD1Database;

  return { db, raw };
}

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "__tests__") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...listSourceFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

describe("manifest, docs & style guards", () => {
  test("manifest matches manifestVersion 2 contract", () => {
    expect(manifest.manifestVersion).toBe(2);
    expect(manifest.id).toBe("downloads");
    expect(manifest.affectsPublicSite).toBe(true);
    expect(manifest.islands.downloads).toBe("./src/island.ts");
    expect(manifest.serverCapabilities.routes).toEqual(["/v1/admin/downloads", "/v1/downloads"]);
    expect(manifest.serverCapabilities.publicReadRoutes).toEqual(["/v1/downloads"]);
    expect(manifest.serverCapabilities.services).toEqual(["db", "router", "mcp"]);
    expect(Object.keys(manifest.i18n).sort()).toEqual(["en", "ja", "zh-CN", "zh-TW"]);
  });

  test("bilingual docs have exact H1 and pass hygiene checks", () => {
    const root = resolve(import.meta.dir, "../..");
    const zh = readFileSync(resolve(root, "docs/zh_CN/index.md"), "utf8");
    const en = readFileSync(resolve(root, "docs/en_US/index.md"), "utf8");
    expect(zh.startsWith("# 资源下载面板\n")).toBe(true);
    expect(en.startsWith("# Download Panels\n")).toBe(true);
    for (const doc of [zh, en]) {
      expect(doc).not.toMatch(/\b1\.0\.1-(?:alpha\d*|dev\.[0-9a-zA-Z.]+)/);
      expect(doc).not.toMatch(/\bpeace\b/i);
    }
  });

  test("island has zero HTML injection sinks and styles ban left borders and custom dots", () => {
    const root = resolve(import.meta.dir, "..");
    const island = readFileSync(resolve(root, "island.ts"), "utf8");
    expect(island).not.toMatch(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b/);

    for (const rel of [
      "styles.less",
      "admin/DownloadsPage.vue",
      "admin/DownloadRow.vue",
      "admin/DownloadEditorDialog.vue",
      "admin/DownloadSettingsDialog.vue",
      "admin/DownloadInsertDialog.vue",
      "admin/DownloadToolbarButton.vue",
      "admin/MirrorListEditor.vue",
      "admin/ProviderIcon.vue",
    ]) {
      const content = readFileSync(resolve(root, rel), "utf8");
      expect(content).not.toMatch(/border-left|border-inline-start/);
      expect(content).not.toContain('@import "@openrin/ui/styles');
    }

    for (const rel of [
      "admin/DownloadsPage.vue",
      "admin/DownloadRow.vue",
      "admin/DownloadEditorDialog.vue",
      "admin/DownloadSettingsDialog.vue",
      "admin/DownloadInsertDialog.vue",
      "admin/DownloadToolbarButton.vue",
      "admin/MirrorListEditor.vue",
      "admin/ProviderIcon.vue",
    ]) {
      const content = readFileSync(resolve(root, rel), "utf8");
      expect(content).not.toMatch(/tone\s*=\s*["']info["']/);
      expect(content).not.toMatch(/dot-span|status-dot/);
    }
  });

  test("all non-test source files are strictly under 300 lines with no .mjs or Node imports", () => {
    const srcDir = resolve(import.meta.dir, "..");
    for (const file of listSourceFiles(srcDir)) {
      expect(file.endsWith(".mjs")).toBe(false);
      const content = readFileSync(file, "utf8");
      const lines = content.split("\n").length;
      expect(lines, `${file} has ${lines} lines`).toBeLessThanOrEqual(300);
      expect(content).not.toMatch(/from\s+["']node:/);
      expect(content).not.toMatch(/from\s+["']bun:sqlite["']/);
    }
  });
});

describe("URL validation & paths", () => {
  test("strictly validates http(s) mirror URLs", () => {
    expect(isValidHttpUrl("https://github.com/openRin/Rin/releases")).toBe(true);
    expect(isValidHttpUrl("http://example.com/file.zip")).toBe(true);
    expect(isValidHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isValidHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isValidHttpUrl("ftp://example.com/file.zip")).toBe(false);
    expect(isValidHttpUrl("/relative/path.zip")).toBe(false);
    expect(isValidHttpUrl("https://")).toBe(false);

    const parsed = parseMirrorsJson(
      JSON.stringify([
        { label: "Direct", url: "https://cdn.example.com/app.zip" },
        {
          label: "Baidu",
          url: "https://pan.baidu.com/s/1abc",
          extractCode: " b123 ",
          provider: "baidu",
        },
        {
          label: "BadProvider",
          url: "https://example.com/ok.zip",
          extractCode: "   ",
          provider: "nonexistent",
        },
        { label: "Evil", url: "javascript:alert(1)" },
        { label: "", url: "https://example.com/no-label.zip" },
      ]),
    );
    expect(parsed).toEqual([
      { label: "Direct", url: "https://cdn.example.com/app.zip" },
      {
        label: "Baidu",
        url: "https://pan.baidu.com/s/1abc",
        extractCode: "b123",
        provider: "baidu",
      },
      { label: "BadProvider", url: "https://example.com/ok.zip" },
    ]);
  });

  test("auto-detects mainstream cloud-drive providers from URL hostname and label keywords", () => {
    expect(DOWNLOAD_PROVIDERS).toHaveLength(17);

    const urlCases: ReadonlyArray<[string, DownloadProvider]> = [
      ["https://pan.baidu.com/s/1abc", "baidu"],
      ["https://www.alipan.com/s/xyz", "aliyun"],
      ["https://www.aliyundrive.com/s/xyz", "aliyun"],
      ["https://www.123pan.com/s/abc", "pan123"],
      ["https://www.123684.com/s/abc", "pan123"],
      ["https://www.123865.com/s/abc", "pan123"],
      ["https://www.123912.com/s/abc", "pan123"],
      ["https://www.123pan.cn/s/abc", "pan123"],
      ["https://pan.quark.cn/s/abc", "quark"],
      ["https://wwa.lanzouj.com/i123", "lanzou"],
      ["https://lanzoui.com/i123", "lanzou"],
      ["https://pan.woozooo.com/i123", "lanzou"],
      ["https://url12.ctfile.com/f/123", "ctfile"],
      ["https://www.pipipan.com/f/123", "ctfile"],
      ["https://github.com/openRin/Rin/releases", "github"],
      ["https://raw.githubusercontent.com/openRin/Rin/main/README.md", "github"],
      ["https://share.weiyun.com/abc", "weiyun"],
      ["https://cloud.189.cn/t/abc", "cloud189"],
      ["https://yunpan.360.cn/surl/abc", "yunpan360"],
      ["https://drive.uc.cn/s/abc", "uc"],
      ["https://www.wenshushu.cn/f/abc", "wenshushu"],
      ["https://ws28.cn/f/abc", "wenshushu"],
      ["https://drive.google.com/file/d/abc/view", "gdrive"],
      ["https://1drv.ms/u/s!abc", "onedrive"],
      ["https://onedrive.live.com/?id=abc", "onedrive"],
      ["https://mega.nz/file/abc#key", "mega"],
      ["https://example.com/archive.zip", "direct"],
    ];

    for (const [url, expected] of urlCases) {
      expect(detectDownloadProvider(url), url).toBe(expected);
    }

    // Label fallbacks
    expect(detectDownloadProvider("https://example.com/1", "百度网盘备用")).toBe("baidu");
    expect(detectDownloadProvider("https://example.com/2", "阿里云盘")).toBe("aliyun");
    expect(detectDownloadProvider("https://example.com/3", "123盘")).toBe("pan123");
    expect(detectDownloadProvider("https://example.com/4", "夸克分享")).toBe("quark");
    expect(detectDownloadProvider("https://example.com/5", "蓝奏云")).toBe("lanzou");
    expect(detectDownloadProvider("https://example.com/6", "城通网盘")).toBe("ctfile");
    expect(detectDownloadProvider("https://example.com/7", "GitHub Release")).toBe("github");
    expect(detectDownloadProvider("https://example.com/8", "腾讯微云")).toBe("weiyun");
    expect(detectDownloadProvider("https://example.com/9", "天翼云")).toBe("cloud189");
    expect(detectDownloadProvider("https://example.com/10", "360网盘")).toBe("yunpan360");
    expect(detectDownloadProvider("https://example.com/11", "UC 网盘")).toBe("uc");
    expect(detectDownloadProvider("https://example.com/12", "文叔叔")).toBe("wenshushu");
    expect(detectDownloadProvider("https://example.com/13", "本地直链")).toBe("direct");
    expect(detectDownloadProvider("https://example.com/14", "Focus App")).toBe("direct");

    // Provider meta & vector icon contracts (zero text monograms)
    for (const id of DOWNLOAD_PROVIDERS) {
      const meta = getProviderMeta(id);
      expect(meta.id).toBe(id);
      expect(meta.brandColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(meta.defaultLabels["zh-CN"].length).toBeGreaterThan(0);
      expect(meta.defaultLabels.en.length).toBeGreaterThan(0);
      const hasDef = Boolean(PROVIDER_ICON_DEFS[id]);
      const hasLucide = Boolean(PROVIDER_LUCIDE_ICONS[id]);
      expect(hasDef || hasLucide).toBe(true);
      expect(hasDef && hasLucide).toBe(false);
    }
    const allProvidersCardHtml = renderNode(
      renderDownloadCard(
        {
          id: 999,
          slug: "all-providers",
          title: "All Providers",
          version: "v1.0",
          fileSize: "1 MB",
          license: "MIT",
          extractCode: null,
          note: null,
          entrySlug: null,
          downloadCount: 0,
          status: "active",
          sortOrder: 0,
          createdAt: "2026-12-20T00:00:00.000Z",
          updatedAt: "2026-12-20T00:00:00.000Z",
          mirrors: DOWNLOAD_PROVIDERS.map((p) => ({
            label: getProviderMeta(p).defaultLabels["zh-CN"],
            url: `https://example.com/${p}`,
            provider: p,
          })),
        },
        "zh-CN",
      ),
    );
    const badgeMatches = [
      ...allProvidersCardHtml.matchAll(
        /<span class="rin-download-provider-badge"[^>]*>([\s\S]*?)<\/span>/g,
      ),
    ];
    expect(badgeMatches.length).toBe(DOWNLOAD_PROVIDERS.length);
    for (const match of badgeMatches) {
      expect(match[1]).toContain("<svg");
      expect(match[1]).not.toMatch(/[度阿夸蓝城微翼文]/);
    }
  });

  test("route matching and localized path building", () => {
    expect(matchDownloadsPath("/downloads")).toEqual({ page: "1" });
    expect(matchDownloadsPath("/downloads/page/3")).toEqual({ page: "3" });
    expect(matchDownloadsPath("/downloads/page/0")).toBeNull();
    expect(matchDownloadsPath("/other")).toBeNull();
    expect(buildDownloadsHref(1, "zh-CN", "zh-CN")).toBe("/downloads");
    expect(buildDownloadsHref(2, "zh-CN", "zh-CN")).toBe("/downloads/page/2");
    expect(buildDownloadsHref(2, "en", "zh-CN")).toBe("/en/downloads/page/2");
  });
});

describe("repository CRUD & atomic hit counter", () => {
  test("creates, updates, toggles status, atomically increments hits, filters, and deletes", async () => {
    const { db } = createSqliteD1();
    await ensureDownloadsTables(db);
    expect(DOWNLOADS_MIGRATIONS[0]?.name).toBe("0001_init_downloads");

    const item = await createDownload(db, {
      slug: "rin-desktop",
      title: "OpenRin Desktop",
      entrySlug: "release-notes",
      version: "v1.0.0",
      fileSize: "42 MB",
      license: "MIT",
      extractCode: "ab12",
      note: "SHA256 verified",
      mirrors: [
        { label: "GitHub", url: "https://github.com/openRin/Rin/releases/tag/v1.0.0" },
        { label: "Direct", url: "https://cdn.example.com/openrin-1.0.0.zip" },
      ],
      sortOrder: 10,
    });
    expect(item.slug).toBe("rin-desktop");
    expect(item.downloadCount).toBe(0);
    expect(item.mirrors).toHaveLength(2);
    expect(item.extractCode).toBe("ab12");

    const hit1 = await incrementDownloadCount(db, item.id);
    const hit2 = await incrementDownloadCount(db, item.id);
    expect(hit1?.downloadCount).toBe(1);
    expect(hit2?.downloadCount).toBe(2);

    const updated = await updateDownload(db, item.id, {
      version: "v1.1.0",
      extractCode: "xy99",
    });
    expect(updated?.version).toBe("v1.1.0");
    expect(updated?.extractCode).toBe("xy99");
    expect(updated?.downloadCount).toBe(2);

    // Toggling to hidden blocks hits and hides from public list
    const hidden = await toggleDownloadStatus(db, item.id);
    expect(hidden?.status).toBe("hidden");
    expect(await incrementDownloadCount(db, item.id)).toBeNull();

    const pubList = await listDownloads(db, { page: 1, pageSize: 20, publicOnly: true });
    expect(pubList.total).toBe(0);

    const adminSearch = await listDownloads(db, {
      page: 1,
      pageSize: 20,
      status: "hidden",
      query: "Desktop",
    });
    expect(adminSearch.total).toBe(1);

    expect(await deleteDownload(db, item.id)).toBe("rin-desktop");
    expect(await getDownloadById(db, item.id)).toBeNull();
    expect(await deleteDownload(db, item.id)).toBeNull();
  });
});

describe("HTTP routes & MCP tools", () => {
  test("public hit sets skipD1Bookmark; admin mutations and MCP tools succeed", async () => {
    const { db } = createSqliteD1();
    await ensureDownloadsTables(db);

    const adminRouter = createDownloadsAdminRoutes(() => db);
    const publicRouter = createDownloadsPublicRoutes(() => db);
    publicRouter.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: { code: err.code, key: err.messageKey } }, err.status as 404);
      }
      throw err;
    });
    expect(typeof adminRouter.fetch).toBe("function");

    // Mount via server plugin
    const mounted = new Map<string, unknown>();
    const registeredTools: string[] = [];
    downloadsServerPlugin.apply(
      {
        require(name: string) {
          if (name === "db") return { raw: db };
          if (name === "router") {
            return {
              route(prefix: string, r: unknown) {
                mounted.set(prefix, r);
                return () => {};
              },
            };
          }
          throw new Error(`Unknown service: ${name}`);
        },
        service(name: string) {
          if (name === "mcp") {
            return {
              registerTool(tool: { name: string }) {
                registeredTools.push(tool.name);
                return () => {};
              },
            };
          }
          return undefined;
        },
        inject: () => {},
        onDispose: () => {},
      } as never,
      {} as never,
    );

    expect(mounted.has("/v1/admin/downloads")).toBe(true);
    expect(mounted.has("/v1/downloads")).toBe(true);
    expect(registeredTools.sort()).toEqual([
      "delete_download",
      "list_downloads",
      "upsert_download",
    ]);

    const created = await createDownload(db, {
      title: "CLI Tool",
      mirrors: [{ label: "Direct", url: "https://example.com/cli.tar.gz" }],
    });

    const hitRes = await publicRouter.fetch(
      new Request(`https://example.com/${created.id}/hit`, { method: "POST" }),
      { DB: db } as never,
      undefined,
    );
    expect(hitRes.status).toBe(200);
    expect(hitRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
    expect(hitRes.headers.get("Cache-Control")).toBe("no-store");
    const hitBody = (await hitRes.json()) as { id: number; downloadCount: number };
    expect(hitBody).toEqual({ id: created.id, downloadCount: 1 });

    const statsRes = await publicRouter.fetch(
      new Request(`https://example.com/stats?ids=${created.id}`),
      { DB: db } as never,
      undefined,
    );
    expect(statsRes.status).toBe(200);
    expect(statsRes.headers.get("Cache-Control")).toBe("no-store");
    const statsBody = (await statsRes.json()) as {
      items: Array<{ id: number; downloadCount: number }>;
    };
    expect(statsBody.items).toEqual([{ id: created.id, downloadCount: 1 }]);

    // Verify hidden resource returns 404 on hit
    await toggleDownloadStatus(db, created.id);
    const hiddenHitRes = await publicRouter.fetch(
      new Request(`https://example.com/${created.id}/hit`, { method: "POST" }),
      { DB: db } as never,
      undefined,
    );
    expect(hiddenHitRes.status).toBe(404);
    expect(hiddenHitRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

    // MCP tools end-to-end
    const byName = new Map(DOWNLOADS_MCP_TOOLS.map((t) => [t.name, t]));
    const mcpCtx = { rawDb: db } as never;

    const badMirror = await byName
      .get("upsert_download")!
      .execute({ title: "Bad", mirrors: [{ label: "XSS", url: "javascript:alert(1)" }] }, mcpCtx);
    expect(badMirror.isError).toBe(true);

    const badProvider = await byName.get("upsert_download")!.execute(
      {
        title: "BadProvider",
        mirrors: [{ label: "X", url: "https://example.com/a.zip", provider: "unknown-drive" }],
      },
      mcpCtx,
    );
    expect(badProvider.isError).toBe(true);

    const upCreate = await byName.get("upsert_download")!.execute(
      {
        slug: "mcp-pack",
        title: "MCP Asset Pack",
        entrySlug: "mcp-post",
        mirrors: [
          {
            label: "Baidu",
            url: "https://pan.baidu.com/s/1mcp",
            extractCode: "m888",
            provider: "baidu",
          },
          { label: "GitHub", url: "https://github.com/openRin/Rin" },
        ],
      },
      mcpCtx,
    );
    expect(upCreate.mutated).toBe(true);
    expect(upCreate.cacheScope).toBe(`${DOWNLOADS_CACHE_SCOPE}|embed:download:mcp-pack`);
    const mcpItem = (
      upCreate.data as {
        item: {
          id: number;
          mirrors: Array<{ extractCode?: string | null; provider?: string | null }>;
        };
      }
    ).item;
    expect(mcpItem.mirrors[0]?.extractCode).toBe("m888");
    expect(mcpItem.mirrors[0]?.provider).toBe("baidu");
    const mcpId = mcpItem.id;

    const upUpdate = await byName
      .get("upsert_download")!
      .execute({ slug: "mcp-pack", version: "v2.0.0" }, mcpCtx);
    expect(upUpdate.mutated).toBe(true);
    expect(upUpdate.cacheScope).toBe(`${DOWNLOADS_CACHE_SCOPE}|embed:download:mcp-pack`);
    expect((upUpdate.data as { action: string; item: { version: string } }).action).toBe("updated");
    expect((upUpdate.data as { item: { version: string } }).item.version).toBe("v2.0.0");

    const upRename = await byName
      .get("upsert_download")!
      .execute({ id: mcpId, slug: "mcp-pack-renamed" }, mcpCtx);
    expect(upRename.mutated).toBe(true);
    expect(upRename.cacheScope).toBe(`${DOWNLOADS_CACHE_SCOPE}|embed:download`);

    const listRes = await byName.get("list_downloads")!.execute({ entrySlug: "mcp-post" }, mcpCtx);
    expect((listRes.data as { items: unknown[] }).items).toHaveLength(1);

    const delRes = await byName.get("delete_download")!.execute({ id: mcpId }, mcpCtx);
    expect(delRes.mutated).toBe(true);
    expect(delRes.cacheScope).toBe(`${DOWNLOADS_CACHE_SCOPE}|embed:download:mcp-pack-renamed`);
  });
});

describe("SSR plugin & island helpers", () => {
  test("renders entry:after-prose via extendPageBatch and /downloads directory with mirrorPaths", async () => {
    const { db, raw } = createSqliteD1();
    await ensureDownloadsTables(db);
    raw.exec(
      `CREATE TABLE entries (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, password_hash TEXT);`,
    );
    raw.exec(`INSERT INTO entries (id, slug, password_hash) VALUES (7, 'hello-downloads', NULL);`);

    const targeted = await createDownload(db, {
      title: "Starter Archive",
      entrySlug: "hello-downloads",
      version: "v1.0",
      fileSize: "12 MB",
      license: "MIT",
      extractCode: "9k2m",
      note: "Portable zip package",
      mirrors: [
        { label: "Direct", url: "https://cdn.example.com/starter.zip" },
        { label: "GitHub", url: "https://github.com/openRin/Rin" },
      ],
    });

    for (let i = 0; i < PUBLIC_PAGE_SIZE * 2; i += 1) {
      await createDownload(db, {
        title: `Directory Resource ${i + 1}`,
        mirrors: [{ label: "Mirror", url: `https://example.com/file-${i + 1}.zip` }],
      });
    }

    const pages = new Map<string, MirrorableSsrPageDefinition<unknown>>();
    const slots = new Map<
      string,
      { fn: (ctx: Record<string, unknown>) => unknown; options?: { order?: number } }
    >();
    const proseEmbeds = new Map<string, SsrProseEmbedProvider>();
    let navProvider: ((site: Record<string, unknown>) => unknown) | null = null;
    let batchContributor:
      | ((args: { db: RinD1Database; params: Record<string, unknown> }) => {
          statements: RinD1PreparedStatement[];
          parse: (results: Array<{ results?: unknown[] }>, state: Record<string, unknown>) => void;
        } | null)
      | null = null;

    downloadsSsrPlugin.apply(
      {
        require() {
          return {
            addNavItem: (fn: (site: Record<string, unknown>) => unknown) => {
              navProvider = fn;
              return () => {};
            },
            addProseEmbed: (type: string, provider: SsrProseEmbedProvider) => {
              proseEmbeds.set(type, provider);
              return () => {};
            },
            extendPageBatch: (_target: string, fn: typeof batchContributor) => {
              batchContributor = fn;
              return () => {};
            },
            addSlot: (
              name: string,
              fn: (ctx: Record<string, unknown>) => unknown,
              options?: { order?: number },
            ) => {
              slots.set(name, { fn, options });
              return () => {};
            },
            addPage: (def: SsrPageDefinition<unknown>) => {
              pages.set(def.id, def as MirrorableSsrPageDefinition<unknown>);
              return () => {};
            },
          };
        },
        onDispose: () => {},
      } as never,
      {} as never,
    );

    expect(slots.get("entry:after-prose")?.options?.order).toBe(-20);
    expect(proseEmbeds.has("download")).toBe(true);
    expect(navProvider!({ locale: "zh-CN" })).toBeNull();
    expect(
      navProvider!({
        locale: "zh-CN",
        publicSettings: { "downloads.settings": { showPublicPage: false } },
      }),
    ).toBeNull();
    expect(
      navProvider!({
        locale: "zh-CN",
        publicSettings: { "downloads.settings": { showPublicPage: true } },
      }),
    ).toMatchObject({ id: "downloads", path: "/downloads" });

    expect(batchContributor).not.toBeNull();
    const contrib = batchContributor!({
      db,
      params: {
        subQuery: "(SELECT id FROM entries WHERE slug = ? LIMIT 1)",
        bindArgs: ["hello-downloads"],
      },
    });
    const batchResults = await db.batch(contrib!.statements);
    const state: Record<string, unknown> = {};
    contrib!.parse(batchResults as Array<{ results?: unknown[] }>, state);
    const extras = state.extras as Record<string, unknown[]>;
    expect(extras[DOWNLOADS_EXTRAS_KEY]).toHaveLength(1);

    // Legacy top-level extractCode renders above grid when no mirror sets its own code
    const slotNode = slots.get("entry:after-prose")!.fn({
      mode: "entry",
      site: { locale: "en" },
      model: { extras },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    const slotHtml = renderNode(slotNode as never);
    expect(slotHtml).toContain("Starter Archive");
    expect(slotHtml).toContain(`data-download-id="${targeted.id}"`);
    expect(slotHtml).toContain("rin-download-extract");
    expect(slotHtml).toContain("rin-download-mirrors-grid");
    expect(slotHtml).toContain("9k2m");
    expect(slotHtml).toContain("--dl-brand:");
    expect(slotHtml).toContain('data-island="downloads:downloads"');

    // Per-mirror extract codes render bottom bar across ALL tiles and suppress legacy top-level bar
    const multiCode = await createDownload(db, {
      title: "Multi Mirror Pack",
      extractCode: "legacy-ignored",
      mirrors: [
        { label: "百度云盘", url: "https://pan.baidu.com/s/123", extractCode: "bd99" },
        { label: "夸克网盘", url: "https://pan.quark.cn/s/456", extractCode: "qk77" },
        { label: "本地下载", url: "https://cdn.example.com/file.zip" },
      ],
    });
    const multiNode = slots.get("entry:after-prose")!.fn({
      mode: "entry",
      site: { locale: "zh-CN" },
      model: { extras: { [DOWNLOADS_EXTRAS_KEY]: [multiCode] } },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    const multiHtml = renderNode(multiNode as never);
    expect(multiHtml).not.toContain('rin-download-extract"');
    expect(multiHtml).not.toContain("legacy-ignored");
    expect(multiHtml).toContain('data-provider="baidu"');
    expect(multiHtml).toContain('data-provider="quark"');
    expect(multiHtml).toContain('data-provider="direct"');
    expect(multiHtml).toContain('data-extract-code="bd99"');
    expect(multiHtml).toContain('data-extract-code="qk77"');
    expect(multiHtml).toContain("免提取码");
    expect(multiHtml.match(/rin-download-mirror-code-bar/g)?.length).toBe(3);

    const dirPage = pages.get("downloads")!;
    expect(dirPage.pluginId).toBe("downloads");

    // Default-off: /downloads returns null and mirrorPaths returns []
    expect(
      await dirPage.load(
        {
          db,
          url: new URL("https://example.com/downloads"),
          preloadedSite: { locale: "zh-CN" },
        } as never,
        { page: "1" },
      ),
    ).toBeNull();
    expect(
      await buildDownloadsMirrorPaths({
        db,
        locales: ["zh-CN", "en"],
        defaultLocale: "zh-CN",
      }),
    ).toEqual([]);

    // Prose embed loadBatch + render + entry:after-prose deduplication
    const embedProvider = proseEmbeds.get("download")!;
    const hiddenDl = await createDownload(db, {
      slug: "hidden-embed",
      title: "Hidden Embed",
      status: "hidden",
      mirrors: [{ label: "Direct", url: "https://example.com/hidden.zip" }],
    });
    const loadedEmbeds = (await embedProvider.loadBatch!({
      db,
      keys: [targeted.slug, hiddenDl.slug, "nonexistent"],
      locale: "zh-CN",
    })) as Map<string, { id: number; slug: string }>;
    expect(loadedEmbeds.has(targeted.slug)).toBe(true);
    expect(loadedEmbeds.has(hiddenDl.slug)).toBe(false);
    expect(loadedEmbeds.has("nonexistent")).toBe(false);
    expect(
      embedProvider.render({
        key: "missing",
        data: loadedEmbeds,
        site: { locale: "zh-CN" },
        model: {},
        renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
      }),
    ).toBeNull();
    const embedHtml = renderNode(
      embedProvider.render({
        key: targeted.slug,
        data: loadedEmbeds,
        site: { locale: "zh-CN" },
        model: {},
        renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
      }) as never,
    );
    expect(embedHtml).toContain("rin-embed-download");
    expect(embedHtml).toContain("Starter Archive");
    expect(embedHtml).not.toContain("rin-download-related");
    expect(embedHtml).toContain('data-island="downloads:downloads"');

    // Dedup in entry:after-prose when slug is already embedded inline
    const dedupedSlot = slots.get("entry:after-prose")!.fn({
      mode: "entry",
      site: { locale: "zh-CN" },
      model: {
        extras: {
          [DOWNLOADS_EXTRAS_KEY]: [targeted],
          [PROSE_EMBEDS_EXTRAS_KEY]: {
            refs: [{ type: "download", key: targeted.slug }],
            dataByType: {},
            keysByType: { download: [targeted.slug] },
          },
        },
      },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    expect(dedupedSlot).toBeNull();

    // Enable showPublicPage in site_settings and verify /downloads + mirrorPaths
    raw.exec(`
      CREATE TABLE site_settings (key TEXT PRIMARY KEY NOT NULL, value_json TEXT NOT NULL, is_public INTEGER DEFAULT 0 NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO site_settings (key, value_json, is_public, updated_at) VALUES ('downloads.settings', '{"showPublicPage":true}', 1, '2026-12-21T00:00:00.000Z');
    `);

    const loaded = await dirPage.load(
      {
        db,
        url: new URL("https://example.com/downloads/page/2"),
        preloadedSite: { locale: "zh-CN" },
      } as never,
      { page: "2" },
    );
    const dirNode = dirPage.render({
      data: loaded!.data,
      theme: {},
      site: { locale: "zh-CN", defaultLocale: "zh-CN" },
      render: () => null,
      slots: {},
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    } as never);
    const dirHtml = renderNode(dirNode as never);
    expect(dirHtml).not.toContain("已发布的工具、安装包与常用资源目录");
    expect(dirHtml).toContain("rin-downloads-pagination-bar");
    expect(dirHtml).toContain('href="/downloads"');
    expect(dirHtml).toContain('href="/downloads/page/3"');

    const mirrorPaths = await buildDownloadsMirrorPaths({
      db,
      locales: ["zh-CN", "en"],
      defaultLocale: "zh-CN",
    });
    expect(mirrorPaths).toContain("/downloads");
    expect(mirrorPaths).toContain("/downloads/page/2");
    expect(mirrorPaths).toContain("/downloads/page/3");
    expect(mirrorPaths).toContain("/en/downloads");
    expect(mirrorPaths).toContain("/en/downloads/page/2");
    expect(mirrorPaths.length).toBeLessThanOrEqual(MAX_MIRROR_PAGES * 2);

    // Island helpers
    let hydratedCount = -1;
    const ok = await hydrateDownloadStats(
      [targeted.id],
      (items) => {
        hydratedCount = items[0]?.downloadCount ?? -1;
      },
      (async () =>
        new Response(JSON.stringify({ items: [{ id: targeted.id, downloadCount: 42 }] }), {
          status: 200,
        })) as unknown as typeof fetch,
    );
    expect(ok).toBe(true);
    expect(hydratedCount).toBe(42);

    let hitUrl = "";
    let hitKeepalive = false;
    sendDownloadHit(targeted.id, {
      fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
        hitUrl = String(url);
        hitKeepalive = Boolean(init?.keepalive);
        return new Response(JSON.stringify({ id: targeted.id, downloadCount: 43 }), {
          status: 200,
        });
      }) as typeof fetch,
    });
    expect(hitUrl).toBe(`/api/v1/downloads/${targeted.id}/hit`);
    expect(hitKeepalive).toBe(true);
  });

  test("bindDownloadCard binds all per-mirror copy buttons with independent state", async () => {
    const copiedValues: string[] = [];
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        clipboard: {
          writeText: async (text: string) => {
            copiedValues.push(text);
          },
        },
      },
    });

    try {
      const makeBtn = (code: string) => {
        const listeners: Record<string, Array<() => void>> = {};
        const labelEl = { textContent: "Copy" };
        const btn = {
          dataset: { extractCode: code, copied: "false" } as Record<string, string>,
          addEventListener(event: string, cb: () => void) {
            const list = listeners[event] ?? [];
            list.push(cb);
            listeners[event] = list;
          },
          querySelector(sel: string) {
            return sel === "[data-rin-download-copy-label]" ? labelEl : null;
          },
          click() {
            for (const cb of listeners.click ?? []) cb();
          },
          labelEl,
        };
        return btn;
      };

      const btn1 = makeBtn("code-a");
      const btn2 = makeBtn("code-b");
      const liveEl = { textContent: "" };
      const card = {
        dataset: {
          copyLabel: "Copy",
          copiedLabel: "Copied",
          copyFailedLabel: "Copy failed",
        } as Record<string, string>,
        querySelectorAll(sel: string) {
          if (sel === "[data-rin-download-copy]") return [btn1, btn2];
          return [];
        },
        querySelector(sel: string) {
          return sel === "[data-rin-download-live]" ? liveEl : null;
        },
      };

      bindDownloadCard(card as unknown as HTMLElement);
      expect(card.dataset.downloadBound).toBe("1");

      btn1.click();
      await Promise.resolve();
      await Promise.resolve();
      expect(copiedValues).toEqual(["code-a"]);
      expect(btn1.dataset.copied).toBe("true");
      expect(btn1.labelEl.textContent).toBe("Copied");
      expect(btn2.dataset.copied).toBe("false");
      expect(btn2.labelEl.textContent).toBe("Copy");

      btn2.click();
      await Promise.resolve();
      await Promise.resolve();
      expect(copiedValues).toEqual(["code-a", "code-b"]);
      expect(btn1.dataset.copied).toBe("true");
      expect(btn2.dataset.copied).toBe("true");
      expect(btn2.labelEl.textContent).toBe("Copied");
    } finally {
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: origNav });
    }
  });
});

describe("downloads security regressions", () => {
  test("rejects credentialed mirror URLs", async () => {
    const { isValidHttpUrl } = await import("../lib/types.ts");
    expect(isValidHttpUrl("https://user:pass@example.com/file.zip")).toBe(false);
    expect(isValidHttpUrl("https://example.com/file.zip")).toBe(true);
  });

  test("admin settings routes do not collide with /:id and mutations emit targeted cache scopes", async () => {
    const { db, raw } = createSqliteD1();
    await ensureDownloadsTables(db);
    raw.exec(`
      CREATE TABLE site_settings (key TEXT PRIMARY KEY NOT NULL, value_json TEXT NOT NULL, is_public INTEGER DEFAULT 0 NOT NULL, updated_at TEXT NOT NULL);
    `);

    const wrapper = new Router<ServerEnv>();
    wrapper.use("*", async (c, next) => {
      c.set("user", { id: 1, role: "admin" } as never);
      c.set("rawDb", db as never);
      await next();
    });
    wrapper.route(
      "/",
      createDownloadsAdminRoutes(() => db),
    );
    wrapper.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: { code: err.code, key: err.messageKey } }, err.status as 400);
      }
      throw err;
    });

    const getDef = await wrapper.fetch(
      new Request("https://example.com/settings"),
      { DB: db } as never,
      undefined,
    );
    expect(getDef.status).toBe(200);
    expect(await getDef.json()).toEqual({ settings: { showPublicPage: false } });

    const putBad = await wrapper.fetch(
      new Request("https://example.com/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ showPublicPage: "yes" }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(putBad.status).toBe(400);

    const putOk = await wrapper.fetch(
      new Request("https://example.com/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ showPublicPage: true }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(putOk.status).toBe(200);
    expect(await putOk.json()).toEqual({ settings: { showPublicPage: true } });

    const postRes = await wrapper.fetch(
      new Request("https://example.com/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: "scoped-dl",
          title: "Scoped DL",
          mirrors: [{ label: "Direct", url: "https://example.com/a.zip" }],
        }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(postRes.status).toBe(201);
    const createdId = ((await postRes.json()) as { item: { id: number } }).item.id;

    const putSameSlug = await wrapper.fetch(
      new Request(`https://example.com/${createdId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: "v1.1" }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(putSameSlug.status).toBe(200);

    const putNewSlug = await wrapper.fetch(
      new Request(`https://example.com/${createdId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: "scoped-dl-v2" }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(putNewSlug.status).toBe(200);

    const toggleRes = await wrapper.fetch(
      new Request(`https://example.com/${createdId}/toggle-status`, { method: "POST" }),
      { DB: db } as never,
      undefined,
    );
    expect(toggleRes.status).toBe(200);

    const delRes = await wrapper.fetch(
      new Request(`https://example.com/${createdId}`, { method: "DELETE" }),
      { DB: db } as never,
      undefined,
    );
    expect(delRes.status).toBe(200);
  });

  test("related entries resolve from entry_embeds and legacy entry_slug with dedup and localization", async () => {
    const { db, raw } = createSqliteD1();
    await ensureDownloadsTables(db);
    raw.exec(`
      CREATE TABLE site_settings (key TEXT PRIMARY KEY NOT NULL, value_json TEXT NOT NULL, is_public INTEGER DEFAULT 0 NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO site_settings (key, value_json, is_public, updated_at) VALUES ('downloads.settings', '{"showPublicPage":true}', 1, '2026-12-21T00:00:00.000Z');
      CREATE TABLE entries (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, type TEXT NOT NULL, status TEXT NOT NULL, listed INTEGER NOT NULL DEFAULT 1, password_hash TEXT, published_at TEXT, created_at TEXT NOT NULL);
      CREATE TABLE entry_translations (id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL, locale TEXT NOT NULL, title TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE entry_embeds (entry_id INTEGER NOT NULL, embed_type TEXT NOT NULL, embed_key TEXT NOT NULL, PRIMARY KEY (entry_id, embed_type, embed_key));
      INSERT INTO entries VALUES
        (1, 'guide-post', 'post', 'published', 1, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (2, 'about-page', 'page', 'published', 1, NULL, '2026-06-16T00:00:00.000Z', '2026-06-16T00:00:00.000Z'),
        (3, 'draft-post', 'post', 'draft', 1, NULL, '2026-06-17T00:00:00.000Z', '2026-06-17T00:00:00.000Z'),
        (4, 'future-post', 'post', 'published', 1, NULL, '2099-01-01T00:00:00.000Z', '2026-06-17T00:00:00.000Z');
      INSERT INTO entry_translations VALUES
        (1, 1, 'zh-CN', '使用指南', 0),
        (2, 1, 'en', 'User Guide', 1),
        (3, 2, 'zh-CN', '关于页', 0),
        (4, 3, 'zh-CN', '草稿文章', 0),
        (5, 4, 'zh-CN', '未来文章', 0);
      INSERT INTO entry_embeds VALUES
        (1, 'download', 'kit'),
        (2, 'download', 'kit'),
        (3, 'download', 'kit'),
        (4, 'download', 'kit');
    `);

    await createDownload(db, {
      slug: "kit",
      entrySlug: "guide-post",
      title: "Starter Kit",
      mirrors: [{ label: "Direct", url: "https://example.com/kit.zip" }],
    });

    const pages = new Map<string, MirrorableSsrPageDefinition<unknown>>();
    downloadsSsrPlugin.apply(
      {
        require() {
          return {
            addNavItem: () => () => {},
            addProseEmbed: () => () => {},
            extendPageBatch: () => () => {},
            addSlot: () => () => {},
            addPage: (def: SsrPageDefinition<unknown>) => {
              pages.set(def.id, def as MirrorableSsrPageDefinition<unknown>);
              return () => {};
            },
          };
        },
        onDispose: () => {},
      } as never,
      {} as never,
    );

    const dirPage = pages.get("downloads")!;
    const loaded = await dirPage.load(
      {
        db,
        url: new URL("https://example.com/en/downloads"),
        locale: "en",
        preloadedSite: {
          locale: "en",
          defaultLocale: "zh-CN",
          publicSettings: {
            "downloads.settings": { showPublicPage: true },
            "entries.config": JSON.stringify({ postPermalinkFormat: "/blog/:year/:slug" }),
          },
        },
      } as never,
      { page: "1" },
    );
    const html = renderNode(
      dirPage.render({
        data: loaded!.data,
        theme: {},
        site: { locale: "en", defaultLocale: "zh-CN" },
        render: () => null,
        slots: {},
        renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
      } as never) as never,
    );
    expect(html).toContain("rin-download-related");
    expect(html).toContain('href="/en/blog/2026/guide-post"');
    expect(html).toContain("User Guide");
    expect(html).toContain('href="/en/about-page"');
    expect(html).toContain("关于页");
    expect(html).not.toContain("草稿文章");
    expect(html).not.toContain("未来文章");
    expect(html.match(/guide-post/g)?.length).toBe(1);
  });

  test("registers editor:toolbar slot as a Vue async component object", () => {
    const slots: Array<{ slot: string; def: { id: string; component: unknown } }> = [];
    const noop = () => () => {};
    const mockAdmin = {
      locale: { value: "zh-CN" },
      addNavItem: noop,
      addRoute: noop,
      addRootRoute: noop,
      addMessages: noop,
      addLocaleLoader: noop,
      addSlot(slot: string, def: { id: string; component: unknown }) {
        slots.push({ slot, def });
        return () => {};
      },
    };
    downloadsAdminPlugin.apply(
      {
        require: () => mockAdmin,
        onDispose: () => {},
      } as never,
      {},
    );
    const toolbar = slots.find(
      (s) => s.slot === "editor:toolbar" && s.def.id === "downloads:insert",
    );
    expect(toolbar).toBeDefined();
    expect(typeof toolbar!.def.component).toBe("object");
    expect(toolbar!.def.component).not.toBeNull();
    expect(typeof toolbar!.def.component).not.toBe("function");
  });

  test("public GET routes run zero DDL and POST /:id/hit degrades gracefully when D1 cannot write", async () => {
    const { db } = createSqliteD1();
    await ensureDownloadsTables(db);
    const created = await createDownload(db, {
      title: "RO Kit",
      mirrors: [{ label: "Direct", url: "https://example.com/ro.zip" }],
    });

    const ddlSqls: string[] = [];
    const readOnlyDb = {
      prepare(sql: string) {
        const inner = db.prepare(sql);
        const isDdl = /^\s*(CREATE|ALTER|DROP)\b/i.test(sql);
        const isWrite = /^\s*(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
        const wrap = (stmt: unknown): unknown => {
          const s = stmt as {
            bind: (...args: unknown[]) => unknown;
            first: () => Promise<unknown>;
            all: () => Promise<unknown>;
            run: () => Promise<unknown>;
          };
          return {
            _raw: s,
            bind: (...args: unknown[]) => wrap(s.bind(...args)),
            first: async () => {
              if (isDdl) ddlSqls.push(sql);
              if (isWrite) throw new Error("D1_ERROR: daily row write limit exceeded");
              return s.first();
            },
            all: async () => {
              if (isDdl) ddlSqls.push(sql);
              if (isWrite) throw new Error("D1_ERROR: daily row write limit exceeded");
              return s.all();
            },
            run: async () => {
              if (isDdl) ddlSqls.push(sql);
              if (isWrite) throw new Error("D1_ERROR: daily row write limit exceeded");
              return s.run();
            },
          };
        };
        return wrap(inner);
      },
      batch: (stmts: Array<{ _raw: unknown }>) => db.batch(stmts.map((s) => s._raw) as never),
    };

    const publicRouter = createDownloadsPublicRoutes(() => readOnlyDb as never);
    const origWarn = console.warn;
    console.warn = () => {};
    try {
      const listRes = await publicRouter.fetch(
        new Request("https://example.com/"),
        { DB: readOnlyDb } as never,
        undefined,
      );
      expect(listRes.status).toBe(200);

      const statsRes = await publicRouter.fetch(
        new Request(`https://example.com/stats?ids=${created.id}`),
        { DB: readOnlyDb } as never,
        undefined,
      );
      expect(statsRes.status).toBe(200);

      const detailRes = await publicRouter.fetch(
        new Request(`https://example.com/${created.id}`),
        { DB: readOnlyDb } as never,
        undefined,
      );
      expect(detailRes.status).toBe(200);

      const hitRes = await publicRouter.fetch(
        new Request(`https://example.com/${created.id}/hit`, { method: "POST" }),
        { DB: readOnlyDb } as never,
        undefined,
      );
      expect(hitRes.status).toBe(200);
      expect(hitRes.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
      expect(await hitRes.json()).toEqual({
        id: created.id,
        downloadCount: 0,
        degraded: true,
      });
      expect(ddlSqls).toHaveLength(0);
    } finally {
      console.warn = origWarn;
    }
  });

  test("MCP list_downloads runs zero DDL on warm and cold DB; mutating tools guard D1 quota errors", async () => {
    const listTool = DOWNLOADS_MCP_TOOLS.find((t) => t.name === "list_downloads")!;
    const upsertTool = DOWNLOADS_MCP_TOOLS.find((t) => t.name === "upsert_download")!;
    const deleteTool = DOWNLOADS_MCP_TOOLS.find((t) => t.name === "delete_download")!;

    const spyOnDb = (baseDb: RinD1Database) => {
      const ddlSqls: string[] = [];
      const ddlRe = /^\s*(CREATE|ALTER|DROP)\b/i;
      const wrapped = {
        prepare(sql: string) {
          const inner = baseDb.prepare(sql);
          const wrap = (stmt: RinD1PreparedStatement): RinD1PreparedStatement =>
            ({
              _raw: stmt,
              _sql: sql,
              bind: (...args: unknown[]) => wrap(stmt.bind(...args)),
              first: async () => {
                if (ddlRe.test(sql)) ddlSqls.push(sql);
                return stmt.first();
              },
              all: async () => {
                if (ddlRe.test(sql)) ddlSqls.push(sql);
                return stmt.all();
              },
              run: async () => {
                if (ddlRe.test(sql)) ddlSqls.push(sql);
                return stmt.run();
              },
            }) as unknown as RinD1PreparedStatement;
          return wrap(inner);
        },
        batch: (stmts: Array<{ _raw: RinD1PreparedStatement; _sql: string }>) => {
          for (const s of stmts) {
            if (ddlRe.test(s._sql)) ddlSqls.push(s._sql);
          }
          return baseDb.batch(stmts.map((s) => s._raw));
        },
      } as unknown as RinD1Database;
      return { db: wrapped, ddlSqls };
    };

    // Warm DB: wrapper is a fresh object not in ensuredDbs, yet list_downloads must run 0 DDL.
    const warmBase = createSqliteD1().db;
    await ensureDownloadsTables(warmBase);
    await createDownload(warmBase, {
      slug: "warm-item",
      title: "Warm Item",
      mirrors: [{ label: "Direct", url: "https://example.com/warm.zip" }],
    });
    const warm = spyOnDb(warmBase);
    const warmRes = await listTool.execute({}, { rawDb: warm.db } as never);
    expect(warmRes.isError).toBeUndefined();
    expect((warmRes.data as { items: Array<{ slug: string }> }).items[0]?.slug).toBe("warm-item");
    expect(warm.ddlSqls).toHaveLength(0);

    // Cold DB: missing table returns empty page without running any CREATE TABLE / DDL.
    const cold = spyOnDb(createSqliteD1().db);
    const coldRes = await listTool.execute({ page: 2, pageSize: 15 }, { rawDb: cold.db } as never);
    expect(coldRes.isError).toBeUndefined();
    expect(coldRes.data).toEqual({ items: [], total: 0, page: 2, pageSize: 15 });
    expect(cold.ddlSqls).toHaveLength(0);

    // Repeated call on the same cold DB still runs zero DDL.
    const coldRes2 = await listTool.execute({}, { rawDb: cold.db } as never);
    expect(coldRes2.isError).toBeUndefined();
    expect(coldRes2.data).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
    expect(cold.ddlSqls).toHaveLength(0);

    // Mutating MCP tools handle D1 read-only/quota errors gracefully instead of throwing.
    const quotaDb = {
      prepare: () => ({
        bind: function () {
          return this;
        },
        first: async () => {
          throw new Error("D1_ERROR: daily row write limit exceeded");
        },
        all: async () => {
          throw new Error("D1_ERROR: daily row write limit exceeded");
        },
        run: async () => {
          throw new Error("D1_ERROR: daily row write limit exceeded");
        },
      }),
      batch: async () => {
        throw new Error("D1_ERROR: daily row write limit exceeded");
      },
    } as unknown as RinD1Database;
    const upsertQuotaRes = await upsertTool.execute(
      {
        title: "Quota Test",
        mirrors: [{ label: "Direct", url: "https://example.com/a.zip" }],
      },
      { rawDb: quotaDb } as never,
    );
    expect(upsertQuotaRes.isError).toBe(true);
    const deleteQuotaRes = await deleteTool.execute({ id: 1 }, { rawDb: quotaDb } as never);
    expect(deleteQuotaRes.isError).toBe(true);
  });

  test("all GET/SSR/embed/mirror paths run zero DDL/PRAGMA on cold missing-schema DB", async () => {
    const { db } = createSqliteD1();
    const ddlOrPragmaSqls: string[] = [];
    const ddlOrPragmaRe = /^\s*(CREATE|ALTER|DROP|PRAGMA)\b/i;

    const coldReadOnlyDb = {
      prepare(sql: string) {
        const inner = db.prepare(sql);
        const wrap = (stmt: RinD1PreparedStatement): RinD1PreparedStatement =>
          ({
            _raw: stmt,
            _sql: sql,
            bind: (...args: unknown[]) => wrap(stmt.bind(...args)),
            first: async () => {
              if (ddlOrPragmaRe.test(sql)) {
                ddlOrPragmaSqls.push(sql);
                throw new Error("D1_ERROR: daily row write limit exceeded");
              }
              return stmt.first();
            },
            all: async () => {
              if (ddlOrPragmaRe.test(sql)) {
                ddlOrPragmaSqls.push(sql);
                throw new Error("D1_ERROR: daily row write limit exceeded");
              }
              return stmt.all();
            },
            run: async () => {
              if (ddlOrPragmaRe.test(sql)) {
                ddlOrPragmaSqls.push(sql);
                throw new Error("D1_ERROR: daily row write limit exceeded");
              }
              return stmt.run();
            },
          }) as unknown as RinD1PreparedStatement;
        return wrap(inner);
      },
      batch: (stmts: Array<{ _raw: RinD1PreparedStatement; _sql: string }>) => {
        for (const s of stmts) {
          if (ddlOrPragmaRe.test(s._sql)) {
            ddlOrPragmaSqls.push(s._sql);
            throw new Error("D1_ERROR: daily row write limit exceeded");
          }
        }
        return db.batch(stmts.map((s) => s._raw));
      },
    } as unknown as RinD1Database;

    const publicRouter = createDownloadsPublicRoutes(() => coldReadOnlyDb);
    publicRouter.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: { code: err.code, key: err.messageKey } }, err.status as 404);
      }
      throw err;
    });

    const pubList = await publicRouter.fetch(
      new Request("https://example.com/"),
      { DB: coldReadOnlyDb } as never,
      undefined,
    );
    expect(pubList.status).toBe(200);
    expect(await pubList.json()).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: PUBLIC_PAGE_SIZE,
    });

    const pubStats = await publicRouter.fetch(
      new Request("https://example.com/stats?ids=1,2"),
      { DB: coldReadOnlyDb } as never,
      undefined,
    );
    expect(pubStats.status).toBe(200);
    expect(await pubStats.json()).toEqual({ items: [] });

    const pubDetail = await publicRouter.fetch(
      new Request("https://example.com/1"),
      { DB: coldReadOnlyDb } as never,
      undefined,
    );
    expect(pubDetail.status).toBe(404);

    const pubHit = await publicRouter.fetch(
      new Request("https://example.com/1/hit", { method: "POST" }),
      { DB: coldReadOnlyDb } as never,
      undefined,
    );
    expect(pubHit.status).toBe(404);
    expect(pubHit.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

    const adminWrapper = new Router<ServerEnv>();
    adminWrapper.use("*", async (c, next) => {
      c.set("user", { id: 1, role: "admin" } as never);
      c.set("rawDb", coldReadOnlyDb as never);
      await next();
    });
    adminWrapper.route(
      "/",
      createDownloadsAdminRoutes(() => coldReadOnlyDb),
    );
    adminWrapper.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: { code: err.code, key: err.messageKey } }, err.status as 404);
      }
      throw err;
    });

    const adminList = await adminWrapper.fetch(
      new Request("https://example.com/"),
      { DB: coldReadOnlyDb } as never,
      undefined,
    );
    expect(adminList.status).toBe(200);
    expect(await adminList.json()).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });

    const adminSettings = await adminWrapper.fetch(
      new Request("https://example.com/settings"),
      { DB: coldReadOnlyDb } as never,
      undefined,
    );
    expect(adminSettings.status).toBe(200);
    expect(await adminSettings.json()).toEqual({ settings: { showPublicPage: false } });

    const adminDetail = await adminWrapper.fetch(
      new Request("https://example.com/1"),
      { DB: coldReadOnlyDb } as never,
      undefined,
    );
    expect(adminDetail.status).toBe(404);

    const pages = new Map<string, MirrorableSsrPageDefinition<unknown>>();
    const proseEmbeds = new Map<string, SsrProseEmbedProvider>();
    downloadsSsrPlugin.apply(
      {
        require() {
          return {
            addNavItem: () => () => {},
            addProseEmbed: (type: string, provider: SsrProseEmbedProvider) => {
              proseEmbeds.set(type, provider);
              return () => {};
            },
            extendPageBatch: () => () => {},
            addSlot: () => () => {},
            addPage: (def: SsrPageDefinition<unknown>) => {
              pages.set(def.id, def as MirrorableSsrPageDefinition<unknown>);
              return () => {};
            },
          };
        },
        onDispose: () => {},
      } as never,
      {} as never,
    );

    // Seed site_settings only (download_resources still missing) to exercise mirrorPaths count query.
    const { db: settingsOnlyBase, raw: settingsOnlyRaw } = createSqliteD1();
    settingsOnlyRaw.exec(
      `CREATE TABLE site_settings (key TEXT PRIMARY KEY NOT NULL, value_json TEXT NOT NULL, is_public INTEGER DEFAULT 0 NOT NULL, updated_at TEXT NOT NULL);
       INSERT INTO site_settings (key, value_json, is_public, updated_at) VALUES ('downloads.settings', '{"showPublicPage":true}', 1, '2026-12-21T00:00:00.000Z');`,
    );
    const settingsOnlyColdDb = {
      prepare(sql: string) {
        const inner = settingsOnlyBase.prepare(sql);
        const wrap = (stmt: RinD1PreparedStatement): RinD1PreparedStatement =>
          ({
            _raw: stmt,
            bind: (...args: unknown[]) => wrap(stmt.bind(...args)),
            first: async () => {
              if (ddlOrPragmaRe.test(sql)) ddlOrPragmaSqls.push(sql);
              return stmt.first();
            },
            all: async () => {
              if (ddlOrPragmaRe.test(sql)) ddlOrPragmaSqls.push(sql);
              return stmt.all();
            },
            run: async () => {
              if (ddlOrPragmaRe.test(sql)) ddlOrPragmaSqls.push(sql);
              return stmt.run();
            },
          }) as unknown as RinD1PreparedStatement;
        return wrap(inner);
      },
      batch: (stmts: Array<{ _raw: RinD1PreparedStatement }>) =>
        settingsOnlyBase.batch(stmts.map((s) => s._raw)),
    } as unknown as RinD1Database;

    const mirrors = await buildDownloadsMirrorPaths({
      db: settingsOnlyColdDb,
      locales: ["zh-CN", "en"],
      defaultLocale: "zh-CN",
    });
    expect(mirrors).toEqual([]);

    const embedRes = (await proseEmbeds.get("download")!.loadBatch!({
      db: coldReadOnlyDb,
      keys: ["missing-a"],
      locale: "zh-CN",
    })) as Map<string, unknown>;
    expect(embedRes.size).toBe(0);

    const pageRes = await pages.get("downloads")!.load(
      {
        db: coldReadOnlyDb,
        url: new URL("https://example.com/downloads"),
        preloadedSite: {
          locale: "zh-CN",
          publicSettings: { "downloads.settings": { showPublicPage: true } },
        },
      } as never,
      { page: "1" },
    );
    expect(pageRes?.data).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: PUBLIC_PAGE_SIZE,
      relatedBySlug: {},
    });

    expect(ddlOrPragmaSqls).toHaveLength(0);
  });

  test("admin mutations return 503 with X-Rin-Degraded and skipD1Bookmark on D1 write quota error", async () => {
    const { db, raw } = createSqliteD1();
    await ensureDownloadsTables(db);
    raw.exec(
      `CREATE TABLE site_settings (key TEXT PRIMARY KEY NOT NULL, value_json TEXT NOT NULL, is_public INTEGER DEFAULT 0 NOT NULL, updated_at TEXT NOT NULL);`,
    );
    const existing = await createDownload(db, {
      title: "Quota Test Item",
      mirrors: [{ label: "Direct", url: "https://example.com/q.zip" }],
    });

    const writeErr = new Error("D1_ERROR: daily row write limit exceeded");
    const quotaDb = {
      prepare(sql: string) {
        const inner = db.prepare(sql);
        const isWrite = /^\s*(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
        const wrap = (stmt: RinD1PreparedStatement): RinD1PreparedStatement =>
          ({
            _raw: stmt,
            bind: (...args: unknown[]) => wrap(stmt.bind(...args)),
            first: async () => {
              if (isWrite) throw writeErr;
              return stmt.first();
            },
            all: async () => {
              if (isWrite) throw writeErr;
              return stmt.all();
            },
            run: async () => {
              if (isWrite) throw writeErr;
              return stmt.run();
            },
          }) as unknown as RinD1PreparedStatement;
        return wrap(inner);
      },
      batch: async () => {
        throw writeErr;
      },
    } as unknown as RinD1Database;

    const wrapper = new Router<ServerEnv>();
    wrapper.use("*", async (c, next) => {
      c.set("user", { id: 1, role: "admin" } as never);
      c.set("rawDb", quotaDb as never);
      await next();
    });
    wrapper.route(
      "/",
      createDownloadsAdminRoutes(() => quotaDb),
    );
    wrapper.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: { code: err.code, key: err.messageKey } }, err.status as 400);
      }
      throw err;
    });

    const origWarn = console.warn;
    console.warn = () => {};
    try {
      const requests = [
        new Request("https://example.com/settings", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ showPublicPage: true }),
        }),
        new Request("https://example.com/", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: "New Item",
            mirrors: [{ label: "Direct", url: "https://example.com/new.zip" }],
          }),
        }),
        new Request(`https://example.com/${existing.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ version: "v2.0" }),
        }),
        new Request(`https://example.com/${existing.id}/toggle-status`, { method: "POST" }),
        new Request(`https://example.com/${existing.id}`, { method: "DELETE" }),
      ];

      for (const req of requests) {
        const res = await wrapper.fetch(req, { DB: quotaDb } as never, undefined);
        expect(res.status, `${req.method} ${req.url}`).toBe(503);
        expect(res.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
        expect(res.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
        const body = (await res.json()) as { error: { code: string } };
        expect(body.error.code).toBe("SERVICE_UNAVAILABLE");
      }
    } finally {
      console.warn = origWarn;
    }
  });

  test("extendPageBatch and entry:after-prose block downloads on password-protected entries", async () => {
    const { db, raw } = createSqliteD1();
    await ensureDownloadsTables(db);
    raw.exec(`
      CREATE TABLE entries (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, password_hash TEXT);
      INSERT INTO entries (id, slug, password_hash) VALUES
        (1, 'public-entry', NULL),
        (2, 'locked-entry', 'pbkdf2$sha256$secret-hash');
    `);

    const publicDownload = await createDownload(db, {
      slug: "pub-dl",
      title: "Public Asset",
      entrySlug: "public-entry",
      extractCode: "pub1",
      mirrors: [{ label: "Direct", url: "https://example.com/public.zip" }],
    });
    const lockedDownload = await createDownload(db, {
      slug: "locked-dl",
      title: "Confidential Asset",
      entrySlug: "locked-entry",
      extractCode: "sec9",
      mirrors: [{ label: "Secret Mirror", url: "https://example.com/secret.zip" }],
    });

    const slots = new Map<string, (ctx: Record<string, unknown>) => unknown>();
    let batchContributor:
      | ((args: { db: RinD1Database; params: Record<string, unknown> }) => {
          statements: RinD1PreparedStatement[];
          parse: (results: Array<{ results?: unknown[] }>, state: Record<string, unknown>) => void;
        } | null)
      | null = null;

    downloadsSsrPlugin.apply(
      {
        require() {
          return {
            addNavItem: () => () => {},
            addProseEmbed: () => () => {},
            extendPageBatch: (_target: string, fn: typeof batchContributor) => {
              batchContributor = fn;
              return () => {};
            },
            addSlot: (name: string, fn: (ctx: Record<string, unknown>) => unknown) => {
              slots.set(name, fn);
              return () => {};
            },
            addPage: () => () => {},
          };
        },
        onDispose: () => {},
      } as never,
      {} as never,
    );

    const runBatchForSlug = async (slug: string) => {
      const contrib = batchContributor!({
        db,
        params: {
          subQuery: "(SELECT id FROM entries WHERE slug = ? LIMIT 1)",
          bindArgs: [slug],
        },
      });
      const results = await db.batch(contrib!.statements);
      const state: Record<string, unknown> = {};
      contrib!.parse(results as Array<{ results?: unknown[] }>, state);
      return (state.extras as Record<string, unknown[]>)[DOWNLOADS_EXTRAS_KEY];
    };

    expect(await runBatchForSlug("public-entry")).toHaveLength(1);
    expect(await runBatchForSlug("locked-entry")).toHaveLength(0);

    const afterProse = slots.get("entry:after-prose")!;
    // Defense in depth: even if extras were pre-populated, entry:after-prose must return null when isProtected is true.
    const protectedNode = afterProse({
      mode: "entry",
      site: { locale: "en" },
      model: {
        entry: { slug: "locked-entry", isProtected: true },
        extras: { [DOWNLOADS_EXTRAS_KEY]: [lockedDownload] },
      },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    expect(protectedNode).toBeNull();

    // Unprotected entry renders normally.
    const publicNode = afterProse({
      mode: "entry",
      site: { locale: "en" },
      model: {
        entry: { slug: "public-entry", isProtected: false },
        extras: { [DOWNLOADS_EXTRAS_KEY]: [publicDownload] },
      },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    const publicHtml = renderNode(publicNode as never);
    expect(publicHtml).toContain("Public Asset");
    expect(publicHtml).toContain("https://example.com/public.zip");
  });

  test("findRelatedEntriesForDownloads excludes unlisted and password-protected entries on both embed and legacy lookups", async () => {
    const { db, raw } = createSqliteD1();
    await ensureDownloadsTables(db);
    raw.exec(`
      CREATE TABLE entries (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        listed INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT,
        published_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE entry_translations (
        id INTEGER PRIMARY KEY,
        entry_id INTEGER NOT NULL,
        locale TEXT NOT NULL,
        title TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE entry_embeds (
        entry_id INTEGER NOT NULL,
        embed_type TEXT NOT NULL,
        embed_key TEXT NOT NULL,
        PRIMARY KEY (entry_id, embed_type, embed_key)
      );
      INSERT INTO entries VALUES
        (1, 'embed-public', 'post', 'published', 1, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (2, 'embed-unlisted', 'post', 'published', 0, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (3, 'embed-protected', 'post', 'published', 1, 'hash-123', '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (4, 'legacy-public', 'post', 'published', 1, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (5, 'legacy-unlisted', 'post', 'published', 0, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (6, 'legacy-protected', 'post', 'published', 1, 'hash-456', '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z');
      INSERT INTO entry_translations VALUES
        (1, 1, 'en', 'Embed Public Title', 0),
        (2, 2, 'en', 'Embed Unlisted Secret', 0),
        (3, 3, 'en', 'Embed Protected Secret', 0),
        (4, 4, 'en', 'Legacy Public Title', 0),
        (5, 5, 'en', 'Legacy Unlisted Secret', 0),
        (6, 6, 'en', 'Legacy Protected Secret', 0);
      INSERT INTO entry_embeds VALUES
        (1, 'download', 'dl-embed'),
        (2, 'download', 'dl-embed'),
        (3, 'download', 'dl-embed');
    `);

    const related = await findRelatedEntriesForDownloads(
      db,
      [
        { slug: "dl-embed", entrySlug: null },
        { slug: "dl-legacy-pub", entrySlug: "legacy-public" },
        { slug: "dl-legacy-unlisted", entrySlug: "legacy-unlisted" },
        { slug: "dl-legacy-protected", entrySlug: "legacy-protected" },
      ],
      { locale: "en", defaultLocale: "en" },
    );

    expect(related["dl-embed"]).toEqual([
      {
        entryId: 1,
        slug: "embed-public",
        title: "Embed Public Title",
        href: "/posts/embed-public",
      },
    ]);
    expect(related["dl-legacy-pub"]).toEqual([
      {
        entryId: 4,
        slug: "legacy-public",
        title: "Legacy Public Title",
        href: "/posts/legacy-public",
      },
    ]);
    expect(related["dl-legacy-unlisted"]).toBeUndefined();
    expect(related["dl-legacy-protected"]).toBeUndefined();
  });

  test("public endpoints, SSR directory, and mirrorPaths isolate protected, unlisted, draft, and scheduled downloads", async () => {
    const { db, raw } = createSqliteD1();
    await ensureDownloadsTables(db);
    raw.exec(`
      CREATE TABLE site_settings (key TEXT PRIMARY KEY NOT NULL, value_json TEXT NOT NULL, is_public INTEGER DEFAULT 0 NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO site_settings (key, value_json, is_public, updated_at) VALUES ('downloads.settings', '{"showPublicPage":true}', 1, '2026-12-21T00:00:00.000Z');
      CREATE TABLE entries (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        listed INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT,
        published_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE entry_translations (
        id INTEGER PRIMARY KEY,
        entry_id INTEGER NOT NULL,
        locale TEXT NOT NULL,
        title TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE entry_embeds (
        entry_id INTEGER NOT NULL,
        embed_type TEXT NOT NULL,
        embed_key TEXT NOT NULL,
        PRIMARY KEY (entry_id, embed_type, embed_key)
      );
      INSERT INTO entries VALUES
        (1, 'pub-entry', 'post', 'published', 1, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (2, 'locked-entry', 'post', 'published', 1, 'pbkdf2$secret', '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (3, 'unlisted-entry', 'post', 'published', 0, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (4, 'draft-entry', 'post', 'draft', 1, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (5, 'scheduled-entry', 'post', 'published', 1, NULL, '2099-01-01T00:00:00.000Z', '2026-06-15T00:00:00.000Z');
      INSERT INTO entry_translations VALUES
        (1, 1, 'en', 'Public Entry', 0),
        (2, 2, 'en', 'Locked Entry', 0),
        (3, 3, 'en', 'Unlisted Entry', 0),
        (4, 4, 'en', 'Draft Entry', 0),
        (5, 5, 'en', 'Scheduled Entry', 0);
    `);

    const mirror = [{ label: "Direct", url: "https://example.com/file.zip" }];
    const standaloneDl = await createDownload(db, {
      slug: "standalone-dl",
      title: "Standalone Public",
      mirrors: mirror,
    });
    const publicSlugDl = await createDownload(db, {
      slug: "pub-slug-dl",
      entrySlug: "pub-entry",
      title: "Public Entry Download",
      mirrors: mirror,
    });
    const mixedEmbedDl = await createDownload(db, {
      slug: "mixed-embed-dl",
      title: "Mixed Embed Public",
      mirrors: mirror,
    });

    const restrictedDownloads = [
      await createDownload(db, {
        slug: "locked-slug-dl",
        entrySlug: "locked-entry",
        title: "Locked Slug Secret",
        mirrors: mirror,
      }),
      await createDownload(db, {
        slug: "unlisted-slug-dl",
        entrySlug: "unlisted-entry",
        title: "Unlisted Slug Secret",
        mirrors: mirror,
      }),
      await createDownload(db, {
        slug: "draft-slug-dl",
        entrySlug: "draft-entry",
        title: "Draft Slug Secret",
        mirrors: mirror,
      }),
      await createDownload(db, {
        slug: "scheduled-slug-dl",
        entrySlug: "scheduled-entry",
        title: "Scheduled Slug Secret",
        mirrors: mirror,
      }),
      await createDownload(db, {
        slug: "orphan-slug-dl",
        entrySlug: "nonexistent-entry",
        title: "Orphan Slug Secret",
        mirrors: mirror,
      }),
      await createDownload(db, {
        slug: "locked-embed-dl",
        title: "Locked Embed Secret",
        mirrors: mirror,
      }),
      await createDownload(db, {
        slug: "unlisted-embed-dl",
        title: "Unlisted Embed Secret",
        mirrors: mirror,
      }),
      await createDownload(db, {
        slug: "draft-embed-dl",
        title: "Draft Embed Secret",
        mirrors: mirror,
      }),
      await createDownload(db, {
        slug: "scheduled-embed-dl",
        title: "Scheduled Embed Secret",
        mirrors: mirror,
      }),
      await createDownload(db, {
        slug: "locked-slug-pub-embed-dl",
        entrySlug: "locked-entry",
        title: "Locked Slug With Public Embed Secret",
        mirrors: mirror,
      }),
    ];

    raw.exec(`
      INSERT INTO entry_embeds VALUES
        (1, 'download', 'mixed-embed-dl'),
        (2, 'download', 'mixed-embed-dl'),
        (2, 'download', 'locked-embed-dl'),
        (3, 'download', 'unlisted-embed-dl'),
        (4, 'download', 'draft-embed-dl'),
        (5, 'download', 'scheduled-embed-dl'),
        (1, 'download', 'locked-slug-pub-embed-dl');
    `);

    const publicIds = [standaloneDl.id, publicSlugDl.id, mixedEmbedDl.id];
    const restrictedIds = restrictedDownloads.map((d) => d.id);
    const allIds = [...publicIds, ...restrictedIds];

    const publicRouter = createDownloadsPublicRoutes(() => db);
    publicRouter.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: { code: err.code, key: err.messageKey } }, err.status as 404);
      }
      throw err;
    });

    // 1. GET /v1/downloads lists only standalone and public-entry downloads
    const listRes = await publicRouter.fetch(
      new Request("https://example.com/?pageSize=50"),
      { DB: db } as never,
      undefined,
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      items: Array<{ id: number; slug: string }>;
      total: number;
    };
    expect(listBody.total).toBe(3);
    expect(listBody.items.map((i) => i.slug).sort()).toEqual([
      "mixed-embed-dl",
      "pub-slug-dl",
      "standalone-dl",
    ]);

    // 2. GET /v1/downloads?entrySlug=... allows public entry, blocks restricted entries
    const pubFilterRes = await publicRouter.fetch(
      new Request("https://example.com/?entrySlug=pub-entry"),
      { DB: db } as never,
      undefined,
    );
    expect(pubFilterRes.status).toBe(200);
    expect(((await pubFilterRes.json()) as { total: number }).total).toBe(1);

    for (const slug of [
      "locked-entry",
      "unlisted-entry",
      "draft-entry",
      "scheduled-entry",
      "nonexistent-entry",
    ]) {
      const res = await publicRouter.fetch(
        new Request(`https://example.com/?entrySlug=${slug}`),
        { DB: db } as never,
        undefined,
      );
      expect(res.status).toBe(200);
      expect(((await res.json()) as { items: unknown[]; total: number }).total, slug).toBe(0);
    }

    // 3. GET /v1/downloads/:id returns 200 for public/standalone and 404 for all restricted
    for (const id of publicIds) {
      const res = await publicRouter.fetch(
        new Request(`https://example.com/${id}`),
        { DB: db } as never,
        undefined,
      );
      expect(res.status, `public id=${id}`).toBe(200);
    }
    for (const dl of restrictedDownloads) {
      const res = await publicRouter.fetch(
        new Request(`https://example.com/${dl.id}`),
        { DB: db } as never,
        undefined,
      );
      expect(res.status, `restricted slug=${dl.slug}`).toBe(404);
    }

    // 4. GET /v1/downloads/stats excludes restricted IDs
    const statsRes = await publicRouter.fetch(
      new Request(`https://example.com/stats?ids=${allIds.join(",")}`),
      { DB: db } as never,
      undefined,
    );
    expect(statsRes.status).toBe(200);
    const statsBody = (await statsRes.json()) as { items: Array<{ id: number }> };
    expect(statsBody.items.map((i) => i.id).sort((a, b) => a - b)).toEqual(
      [...publicIds].sort((a, b) => a - b),
    );

    // 5. POST /v1/downloads/:id/hit increments only public/standalone and returns 404 for restricted
    for (const id of publicIds) {
      const res = await publicRouter.fetch(
        new Request(`https://example.com/${id}/hit`, { method: "POST" }),
        { DB: db } as never,
        undefined,
      );
      expect(res.status, `hit public id=${id}`).toBe(200);
      expect(((await res.json()) as { downloadCount: number }).downloadCount).toBe(1);
    }
    for (const dl of restrictedDownloads) {
      const res = await publicRouter.fetch(
        new Request(`https://example.com/${dl.id}/hit`, { method: "POST" }),
        { DB: db } as never,
        undefined,
      );
      expect(res.status, `hit restricted slug=${dl.slug}`).toBe(404);
      expect((await getDownloadById(db, dl.id))?.downloadCount).toBe(0);
    }

    // 5b. Degraded D1 write-quota fallback on POST /:id/hit must still return 404 for restricted IDs
    const writeErr = new Error("D1_ERROR: daily row write limit exceeded");
    const quotaDb = {
      prepare(sql: string) {
        const inner = db.prepare(sql);
        const isWrite = /^\s*(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
        const wrap = (stmt: RinD1PreparedStatement): RinD1PreparedStatement =>
          ({
            _raw: stmt,
            bind: (...args: unknown[]) => wrap(stmt.bind(...args)),
            first: async () => {
              if (isWrite) throw writeErr;
              return stmt.first();
            },
            all: async () => {
              if (isWrite) throw writeErr;
              return stmt.all();
            },
            run: async () => {
              if (isWrite) throw writeErr;
              return stmt.run();
            },
          }) as unknown as RinD1PreparedStatement;
        return wrap(inner);
      },
      batch: (stmts: Array<{ _raw: RinD1PreparedStatement }>) => db.batch(stmts.map((s) => s._raw)),
    } as unknown as RinD1Database;
    const quotaPublicRouter = createDownloadsPublicRoutes(() => quotaDb);
    quotaPublicRouter.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: { code: err.code, key: err.messageKey } }, err.status as 404);
      }
      throw err;
    });
    const origWarn = console.warn;
    console.warn = () => {};
    try {
      const restrictedQuotaHit = await quotaPublicRouter.fetch(
        new Request(`https://example.com/${restrictedDownloads[0]!.id}/hit`, { method: "POST" }),
        { DB: quotaDb } as never,
        undefined,
      );
      expect(restrictedQuotaHit.status).toBe(404);
    } finally {
      console.warn = origWarn;
    }

    // 6. /downloads SSR page excludes restricted downloads
    const pages = new Map<string, MirrorableSsrPageDefinition<unknown>>();
    downloadsSsrPlugin.apply(
      {
        require() {
          return {
            addNavItem: () => () => {},
            addProseEmbed: () => () => {},
            extendPageBatch: () => () => {},
            addSlot: () => () => {},
            addPage: (def: SsrPageDefinition<unknown>) => {
              pages.set(def.id, def as MirrorableSsrPageDefinition<unknown>);
              return () => {};
            },
          };
        },
        onDispose: () => {},
      } as never,
      {} as never,
    );
    const dirPage = pages.get("downloads")!;
    const loaded = await dirPage.load(
      {
        db,
        url: new URL("https://example.com/downloads"),
        preloadedSite: {
          locale: "en",
          defaultLocale: "en",
          publicSettings: { "downloads.settings": { showPublicPage: true } },
        },
      } as never,
      { page: "1" },
    );
    const ssrHtml = renderNode(
      dirPage.render({
        data: loaded!.data,
        theme: {},
        site: { locale: "en", defaultLocale: "en" },
        render: () => null,
        slots: {},
        renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
      } as never) as never,
    );
    expect(ssrHtml).toContain("Standalone Public");
    expect(ssrHtml).toContain("Public Entry Download");
    expect(ssrHtml).toContain("Mixed Embed Public");
    for (const dl of restrictedDownloads) {
      expect(ssrHtml).not.toContain(dl.title);
    }

    // 7. buildDownloadsMirrorPaths counts only public/standalone downloads (3 + (PUBLIC_PAGE_SIZE - 3) = 1 page, even with 10 restricted downloads)
    for (let i = 0; i < PUBLIC_PAGE_SIZE - 3; i += 1) {
      await createDownload(db, {
        title: `Filler Public ${i + 1}`,
        mirrors: mirror,
      });
    }
    const mirrorPaths = await buildDownloadsMirrorPaths({
      db,
      locales: ["zh-CN", "en"],
      defaultLocale: "zh-CN",
    });
    expect(mirrorPaths).toEqual(["/downloads", "/en/downloads"]);

    // 8. Admin endpoints and unrestricted getDownloadById still see all downloads
    const adminWrapper = new Router<ServerEnv>();
    adminWrapper.use("*", async (c, next) => {
      c.set("user", { id: 1, role: "admin" } as never);
      c.set("rawDb", db as never);
      await next();
    });
    adminWrapper.route(
      "/",
      createDownloadsAdminRoutes(() => db),
    );
    const adminList = await adminWrapper.fetch(
      new Request("https://example.com/?pageSize=50"),
      { DB: db } as never,
      undefined,
    );
    expect(adminList.status).toBe(200);
    expect(((await adminList.json()) as { total: number }).total).toBe(
      PUBLIC_PAGE_SIZE + restrictedDownloads.length,
    );
    const adminDetail = await adminWrapper.fetch(
      new Request(`https://example.com/${restrictedDownloads[0]!.id}`),
      { DB: db } as never,
      undefined,
    );
    expect(adminDetail.status).toBe(200);
  });

  test("falls back cleanly when entries exists without entry_embeds", async () => {
    const { db, raw } = createSqliteD1();
    await ensureDownloadsTables(db);
    raw.exec(`
      CREATE TABLE entries (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        listed INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT,
        published_at TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO entries VALUES
        (1, 'pub-only', 'post', 'published', 1, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z'),
        (2, 'draft-only', 'post', 'draft', 1, NULL, '2026-06-15T00:00:00.000Z', '2026-06-15T00:00:00.000Z');
    `);
    const mirror = [{ label: "Direct", url: "https://example.com/file.zip" }];
    const pubDl = await createDownload(db, {
      slug: "no-embeds-pub",
      entrySlug: "pub-only",
      title: "Pub No Embeds",
      mirrors: mirror,
    });
    const draftDl = await createDownload(db, {
      slug: "no-embeds-draft",
      entrySlug: "draft-only",
      title: "Draft No Embeds",
      mirrors: mirror,
    });

    const list = await listDownloads(db, { page: 1, pageSize: 20, publicOnly: true });
    expect(list.items.map((i) => i.slug)).toEqual(["no-embeds-pub"]);
    expect(await getDownloadById(db, pubDl.id, { publicOnly: true })).not.toBeNull();
    expect(await getDownloadById(db, draftDl.id, { publicOnly: true })).toBeNull();
    expect(await incrementDownloadCount(db, draftDl.id)).toBeNull();
  });
});
