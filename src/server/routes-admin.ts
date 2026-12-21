import type { RinD1Database } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requirePermission } from "@openrin/server/auth";
import { setCacheScope } from "@openrin/server/cache-scope";
import { AppError, validateJson } from "@openrin/server/errors";
import { registerDownloadsServerErrors } from "../i18n/errors.ts";
import {
  ADMIN_PAGE_SIZE,
  type CreateDownloadInput,
  CreateDownloadSchema,
  DOWNLOADS_CACHE_SCOPE,
  type DownloadStatus,
  type DownloadsSettings,
  DownloadsSettingsSchema,
  isValidHttpUrl,
  type UpdateDownloadInput,
  UpdateDownloadSchema,
} from "../lib/types.ts";
import { ensureDownloadsTables } from "../migrations.ts";
import {
  createDownload,
  deleteDownload,
  getDownloadById,
  listDownloads,
  toggleDownloadStatus,
  updateDownload,
} from "./repository.ts";
import { readDownloadsSettings, writeDownloadsSettings } from "./settings.ts";

function parseDownloadId(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError("BAD_REQUEST", 400, "downloads.invalidId");
  }
  return num;
}

function parseStatusFilter(raw: string | undefined): DownloadStatus | null {
  if (raw === "active" || raw === "hidden") return raw;
  return null;
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed/i.test(msg);
}

function assertValidMirrors(mirrors: ReadonlyArray<{ url: string }> | undefined): void {
  if (!mirrors) return;
  for (const m of mirrors) {
    if (!isValidHttpUrl(m.url)) {
      throw new AppError("BAD_REQUEST", 400, "downloads.invalidMirrorUrl");
    }
  }
}

export function createDownloadsAdminRoutes(getDb: () => RinD1Database) {
  registerDownloadsServerErrors();
  const app = new Router<ServerEnv>();
  app.use("*", requirePermission("site:manage"));

  app.get("/", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensureDownloadsTables(db);
    const page = Number(c.req.query("page") ?? "1") || 1;
    const pageSize = Number(c.req.query("pageSize") ?? String(ADMIN_PAGE_SIZE)) || ADMIN_PAGE_SIZE;
    const status = parseStatusFilter(c.req.query("status"));
    const query = c.req.query("q") ?? "";
    const result = await listDownloads(db, { page, pageSize, status, query });
    return c.json(result);
  });

  app.get("/settings", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const settings = await readDownloadsSettings(db);
    return c.json({ settings });
  });

  app.put(
    "/settings",
    validateJson(DownloadsSettingsSchema, "downloads.invalidPayload"),
    async (c) => {
      const db = c.get("rawDb") ?? getDb();
      const input = c.req.valid<DownloadsSettings>("json");
      const settings = await writeDownloadsSettings(db, input);
      setCacheScope(c, "full");
      return c.json({ settings });
    },
  );

  app.get("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensureDownloadsTables(db);
    const id = parseDownloadId(c.req.param("id"));
    const item = await getDownloadById(db, id);
    if (!item) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
    return c.json({ item });
  });

  app.post("/", validateJson(CreateDownloadSchema, "downloads.invalidPayload"), async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensureDownloadsTables(db);
    const input = c.req.valid<CreateDownloadInput>("json");
    assertValidMirrors(input.mirrors);
    let created: Awaited<ReturnType<typeof createDownload>>;
    try {
      created = await createDownload(db, input);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError("CONFLICT", 409, "downloads.duplicateSlug");
      }
      throw err;
    }
    setCacheScope(c, `${DOWNLOADS_CACHE_SCOPE}|embed:download:${created.slug}`);
    return c.json({ item: created }, 201);
  });

  app.put("/:id", validateJson(UpdateDownloadSchema, "downloads.invalidPayload"), async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensureDownloadsTables(db);
    const id = parseDownloadId(c.req.param("id"));
    const input = c.req.valid<UpdateDownloadInput>("json");
    assertValidMirrors(input.mirrors);
    const existing = await getDownloadById(db, id);
    if (!existing) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
    let updated: Awaited<ReturnType<typeof updateDownload>>;
    try {
      updated = await updateDownload(db, id, input);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError("CONFLICT", 409, "downloads.duplicateSlug");
      }
      throw err;
    }
    if (!updated) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
    const scope =
      updated.slug === existing.slug
        ? `${DOWNLOADS_CACHE_SCOPE}|embed:download:${updated.slug}`
        : `${DOWNLOADS_CACHE_SCOPE}|embed:download`;
    setCacheScope(c, scope);
    return c.json({ item: updated });
  });

  app.post("/:id/toggle-status", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensureDownloadsTables(db);
    const id = parseDownloadId(c.req.param("id"));
    const updated = await toggleDownloadStatus(db, id);
    if (!updated) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
    setCacheScope(c, `${DOWNLOADS_CACHE_SCOPE}|embed:download:${updated.slug}`);
    return c.json({ item: updated });
  });

  app.delete("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensureDownloadsTables(db);
    const id = parseDownloadId(c.req.param("id"));
    const deletedSlug = await deleteDownload(db, id);
    if (!deletedSlug) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
    setCacheScope(c, `${DOWNLOADS_CACHE_SCOPE}|embed:download:${deletedSlug}`);
    return c.json({ ok: true });
  });

  return app;
}
