import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { RinD1Database, RinD1PreparedStatement } from "@openrin/contracts";
import { jsx, renderNode } from "@openrin/jsx";
import type { SsrPageDefinition } from "@openrin/plugin-kernel/ssr";
import { hydrateDownloadStats, sendDownloadHit } from "../island.ts";
import { buildDownloadsHref, matchDownloadsPath } from "../lib/paths.ts";
import {
  DOWNLOADS_CACHE_SCOPE,
  DOWNLOADS_EXTRAS_KEY,
  isValidHttpUrl,
  MAX_MIRROR_PAGES,
  parseMirrorsJson,
  PUBLIC_PAGE_SIZE,
} from "../lib/types.ts";
import { AppError } from "@openrin/server/errors";
import { DOWNLOADS_MIGRATIONS, ensureDownloadsTables } from "../migrations.ts";
import { downloadsServerPlugin } from "../server.ts";
import { DOWNLOADS_MCP_TOOLS } from "../server/mcp-tools.ts";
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
import {
  buildDownloadsMirrorPaths,
  downloadsSsrPlugin,
  type MirrorableSsrPageDefinition,
} from "../ssr.tsx";
import manifest from "../../rin.plugin.json" with { type: "json" };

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
      "admin/MirrorListEditor.vue",
    ]) {
      const content = readFileSync(resolve(root, rel), "utf8");
      expect(content).not.toMatch(/border-left|border-inline-start/);
      expect(content).not.toContain('@import "@openrin/ui/styles');
    }

    for (const rel of [
      "admin/DownloadsPage.vue",
      "admin/DownloadRow.vue",
      "admin/DownloadEditorDialog.vue",
      "admin/MirrorListEditor.vue",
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
        { label: "Evil", url: "javascript:alert(1)" },
        { label: "", url: "https://example.com/no-label.zip" },
      ]),
    );
    expect(parsed).toEqual([{ label: "Direct", url: "https://cdn.example.com/app.zip" }]);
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

    expect(await deleteDownload(db, item.id)).toBe(true);
    expect(await getDownloadById(db, item.id)).toBeNull();
  });
});

describe("HTTP routes & MCP tools", () => {
  test("public hit sets cacheScope none & skipD1Bookmark; admin mutations set plugin:downloads", async () => {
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
    expect(hitRes.headers.get("X-Rin-Cache-Scope")).toBe("none");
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
    const statsBody = (await statsRes.json()) as { items: Array<{ id: number; downloadCount: number }> };
    expect(statsBody.items).toEqual([{ id: created.id, downloadCount: 1 }]);

    // Verify hidden resource returns 404 on hit
    await toggleDownloadStatus(db, created.id);
    const hiddenHitRes = await publicRouter.fetch(
      new Request(`https://example.com/${created.id}/hit`, { method: "POST" }),
      { DB: db } as never,
      undefined,
    );
    expect(hiddenHitRes.status).toBe(404);
    expect(hiddenHitRes.headers.get("X-Rin-Cache-Scope")).toBe("none");
    expect(hiddenHitRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

    // MCP tools end-to-end
    const byName = new Map(DOWNLOADS_MCP_TOOLS.map((t) => [t.name, t]));
    const mcpCtx = { rawDb: db } as never;

    const badMirror = await byName.get("upsert_download")!.execute(
      { title: "Bad", mirrors: [{ label: "XSS", url: "javascript:alert(1)" }] },
      mcpCtx,
    );
    expect(badMirror.isError).toBe(true);

    const upCreate = await byName.get("upsert_download")!.execute(
      {
        slug: "mcp-pack",
        title: "MCP Asset Pack",
        entrySlug: "mcp-post",
        mirrors: [{ label: "GitHub", url: "https://github.com/openRin/Rin" }],
      },
      mcpCtx,
    );
    expect(upCreate.mutated).toBe(true);
    expect(upCreate.cacheScope).toBe(DOWNLOADS_CACHE_SCOPE);
    const mcpId = (upCreate.data as { item: { id: number } }).item.id;

    const upUpdate = await byName.get("upsert_download")!.execute(
      { slug: "mcp-pack", version: "v2.0.0" },
      mcpCtx,
    );
    expect(upUpdate.mutated).toBe(true);
    expect((upUpdate.data as { action: string; item: { version: string } }).action).toBe("updated");
    expect((upUpdate.data as { item: { version: string } }).item.version).toBe("v2.0.0");

    const listRes = await byName.get("list_downloads")!.execute({ entrySlug: "mcp-post" }, mcpCtx);
    expect((listRes.data as { items: unknown[] }).items).toHaveLength(1);

    const delRes = await byName.get("delete_download")!.execute({ id: mcpId }, mcpCtx);
    expect(delRes.mutated).toBe(true);
    expect(delRes.cacheScope).toBe(DOWNLOADS_CACHE_SCOPE);

    const adminSrc = readFileSync(resolve(import.meta.dir, "../server/routes-admin.ts"), "utf8");
    expect(adminSrc).toContain("setCacheScope(c, DOWNLOADS_CACHE_SCOPE)");
  });
});

describe("SSR plugin & island helpers", () => {
  test("renders entry:after-prose via extendPageBatch and /downloads directory with mirrorPaths", async () => {
    const { db, raw } = createSqliteD1();
    await ensureDownloadsTables(db);
    raw.exec(`CREATE TABLE entries (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE);`);
    raw.exec(`INSERT INTO entries (id, slug) VALUES (7, 'hello-downloads');`);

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
            extendPageBatch: (_target: string, fn: typeof batchContributor) => {
              batchContributor = fn;
              return () => {};
            },
            addSlot: (name: string, fn: (ctx: Record<string, unknown>) => unknown) => {
              slots.set(name, fn);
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

    const slotNode = slots.get("entry:after-prose")!({
      mode: "entry",
      site: { locale: "en" },
      model: { extras },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    const slotHtml = renderNode(slotNode as never);
    expect(slotHtml).toContain("Starter Archive");
    expect(slotHtml).toContain(`data-download-id="${targeted.id}"`);
    expect(slotHtml).toContain("9k2m");
    expect(slotHtml).toContain('data-island="downloads:downloads"');

    const dirPage = pages.get("downloads")!;
    expect(dirPage.pluginId).toBe("downloads");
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
});
