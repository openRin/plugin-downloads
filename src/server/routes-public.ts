import type { RinD1Database } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { skipD1Bookmark } from "@openrin/server/d1-session";
import { AppError, isD1ReadOnlyOrQuotaError } from "@openrin/server/errors";
import { rateLimit } from "@openrin/server/rate-limit";
import { registerDownloadsServerErrors } from "../i18n/errors.ts";
import { MAX_PUBLIC_PAGE_SIZE, MAX_STATS_BATCH_IDS, PUBLIC_PAGE_SIZE } from "../lib/types.ts";
import { catchMissingDownloadsSchema, isMissingDownloadsSchemaError } from "../migrations.ts";
import {
  getDownloadById,
  getDownloadStatsByIds,
  incrementDownloadCount,
  listDownloads,
} from "./repository.ts";

function parseDownloadId(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError("BAD_REQUEST", 400, "downloads.invalidId");
  }
  return num;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : fallback;
}

function parseIdsParam(raw: string | undefined): number[] {
  if (!raw) return [];
  const out = new Set<number>();
  for (const part of raw.split(",")) {
    const num = Number(part.trim());
    if (Number.isInteger(num) && num > 0) {
      out.add(num);
      if (out.size >= MAX_STATS_BATCH_IDS) break;
    }
  }
  return [...out];
}

export function createDownloadsPublicRoutes(getDb: () => RinD1Database) {
  registerDownloadsServerErrors();
  const app = new Router<ServerEnv>();

  app.get("/", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const page = parsePositiveInt(c.req.query("page"), 1);
    const requestedSize = parsePositiveInt(c.req.query("pageSize"), PUBLIC_PAGE_SIZE);
    const pageSize = Math.min(MAX_PUBLIC_PAGE_SIZE, requestedSize);
    const entrySlug = c.req.query("entrySlug")?.trim() || null;
    const query = c.req.query("q") ?? "";

    const result = await catchMissingDownloadsSchema(
      () =>
        listDownloads(db, {
          page,
          pageSize,
          publicOnly: true,
          entrySlug,
          query,
        }),
      () => ({ items: [], total: 0, page: 1, pageSize }),
    );
    c.header("Cache-Control", "public, max-age=30, s-maxage=60");
    return c.json(result);
  });

  app.get("/stats", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const ids = parseIdsParam(c.req.query("ids"));
    c.header("Cache-Control", "no-store");
    if (ids.length === 0) {
      return c.json({ items: [] });
    }
    const items = await catchMissingDownloadsSchema(
      () => getDownloadStatsByIds(db, ids),
      () => [],
    );
    return c.json({ items });
  });

  app.get("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parseDownloadId(c.req.param("id"));
    const item = await catchMissingDownloadsSchema(
      () => getDownloadById(db, id, { publicOnly: true }),
      () => null,
    );
    if (!item) {
      throw new AppError("NOT_FOUND", 404, "downloads.notFound");
    }
    c.header("Cache-Control", "no-store");
    return c.json({ item });
  });

  app.post(
    "/:id/hit",
    rateLimit({ scope: "downloads:hit", limit: 60, windowSec: 60 }),
    async (c) => {
      skipD1Bookmark(c);

      const db = c.get("rawDb") ?? getDb();
      const id = parseDownloadId(c.req.param("id"));
      c.header("Cache-Control", "no-store");
      try {
        const stats = await incrementDownloadCount(db, id);
        if (!stats) {
          throw new AppError("NOT_FOUND", 404, "downloads.notFound");
        }
        return c.json(stats);
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (isMissingDownloadsSchemaError(err)) {
          throw new AppError("NOT_FOUND", 404, "downloads.notFound");
        }
        if (!isD1ReadOnlyOrQuotaError(err)) throw err;
        console.warn(
          "[downloads] D1 write unavailable; returning current count without increment:",
          err,
        );
        const item = await catchMissingDownloadsSchema(
          () => getDownloadById(db, id, { publicOnly: true }),
          () => null,
        );
        if (!item) {
          throw new AppError("NOT_FOUND", 404, "downloads.notFound");
        }
        c.header("X-Rin-Degraded", "d1-write-quota");
        return c.json({ id: item.id, downloadCount: item.downloadCount, degraded: true });
      }
    },
  );

  return app;
}
