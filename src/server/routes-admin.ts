import type { RinD1Database } from "@openrin/contracts";
import { Router, type RouterContext } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requirePermission } from "@openrin/server/auth";
import { skipD1Bookmark } from "@openrin/server/d1-session";
import {
  AppError,
  isD1ReadOnlyOrQuotaError,
  localizedErrorPayload,
  validateJson,
} from "@openrin/server/errors";
import { registerDownloadsServerErrors } from "../i18n/errors.ts";
import {
  ADMIN_PAGE_SIZE,
  type CreateDownloadInput,
  CreateDownloadSchema,
  type DownloadStatus,
  type DownloadsSettings,
  DownloadsSettingsSchema,
  isValidHttpUrl,
  type UpdateDownloadInput,
  UpdateDownloadSchema,
} from "../lib/types.ts";
import { catchMissingDownloadsSchema, ensureDownloadsTables } from "../migrations.ts";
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

async function d1QuotaResponse(c: RouterContext<ServerEnv>) {
  skipD1Bookmark(c);
  return c.json(
    await localizedErrorPayload(c, "SERVICE_UNAVAILABLE", "common.d1QuotaExceeded"),
    503,
    { "X-Rin-Degraded": "d1-write-quota" },
  );
}

export function createDownloadsAdminRoutes(getDb: () => RinD1Database) {
  registerDownloadsServerErrors();
  const app = new Router<ServerEnv>();
  app.use("*", requirePermission("site:manage"));

  app.get("/", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const page = Number(c.req.query("page") ?? "1") || 1;
    const pageSize = Number(c.req.query("pageSize") ?? String(ADMIN_PAGE_SIZE)) || ADMIN_PAGE_SIZE;
    const status = parseStatusFilter(c.req.query("status"));
    const query = c.req.query("q") ?? "";
    const result = await catchMissingDownloadsSchema(
      () => listDownloads(db, { page, pageSize, status, query }),
      () => ({
        items: [],
        total: 0,
        page: 1,
        pageSize: Math.max(1, Math.min(50, Math.floor(pageSize))),
      }),
    );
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
      try {
        const settings = await writeDownloadsSettings(db, input);
        return c.json({ settings });
      } catch (err) {
        if (isD1ReadOnlyOrQuotaError(err)) {
          console.warn("[downloads] settings save degraded due to D1 quota/read-only:", err);
          return d1QuotaResponse(c);
        }
        throw err;
      }
    },
  );

  app.get("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parseDownloadId(c.req.param("id"));
    const item = await catchMissingDownloadsSchema(
      () => getDownloadById(db, id),
      () => null,
    );
    if (!item) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
    return c.json({ item });
  });

  app.post("/", validateJson(CreateDownloadSchema, "downloads.invalidPayload"), async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const input = c.req.valid<CreateDownloadInput>("json");
    assertValidMirrors(input.mirrors);
    try {
      await ensureDownloadsTables(db);
      const created = await createDownload(db, input);
      return c.json({ item: created }, 201);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError("CONFLICT", 409, "downloads.duplicateSlug");
      }
      if (isD1ReadOnlyOrQuotaError(err)) {
        console.warn("[downloads] create degraded due to D1 quota/read-only:", err);
        return d1QuotaResponse(c);
      }
      throw err;
    }
  });

  app.put("/:id", validateJson(UpdateDownloadSchema, "downloads.invalidPayload"), async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parseDownloadId(c.req.param("id"));
    const input = c.req.valid<UpdateDownloadInput>("json");
    assertValidMirrors(input.mirrors);
    try {
      await ensureDownloadsTables(db);
      const existing = await getDownloadById(db, id);
      if (!existing) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
      const updated = await updateDownload(db, id, input);
      if (!updated) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
      return c.json({ item: updated });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (isUniqueConstraintError(err)) {
        throw new AppError("CONFLICT", 409, "downloads.duplicateSlug");
      }
      if (isD1ReadOnlyOrQuotaError(err)) {
        console.warn("[downloads] update degraded due to D1 quota/read-only:", err);
        return d1QuotaResponse(c);
      }
      throw err;
    }
  });

  app.post("/:id/toggle-status", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parseDownloadId(c.req.param("id"));
    try {
      await ensureDownloadsTables(db);
      const updated = await toggleDownloadStatus(db, id);
      if (!updated) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
      return c.json({ item: updated });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (isD1ReadOnlyOrQuotaError(err)) {
        console.warn("[downloads] toggle-status degraded due to D1 quota/read-only:", err);
        return d1QuotaResponse(c);
      }
      throw err;
    }
  });

  app.delete("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parseDownloadId(c.req.param("id"));
    try {
      await ensureDownloadsTables(db);
      const deletedSlug = await deleteDownload(db, id);
      if (!deletedSlug) throw new AppError("NOT_FOUND", 404, "downloads.notFound");
      return c.json({ ok: true });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (isD1ReadOnlyOrQuotaError(err)) {
        console.warn("[downloads] delete degraded due to D1 quota/read-only:", err);
        return d1QuotaResponse(c);
      }
      throw err;
    }
  });

  return app;
}
