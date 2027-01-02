import type { RinD1Database } from "@openrin/contracts";
import {
  type DownloadResourceDTO,
  type DownloadStatsDTO,
  type DownloadStatus,
  type PaginatedDownloadsResult,
  parseMirrorsJson,
} from "../lib/types.ts";
import {
  buildPublicEntryVisibilityClause,
  withPublicVisibilityFallback,
} from "./public-visibility.ts";

export interface DownloadRow {
  id: number;
  slug: string;
  entry_slug: string | null;
  title: string;
  version: string | null;
  file_size: string | null;
  license: string | null;
  extract_code: string | null;
  note: string | null;
  mirrors_json: string;
  download_count: number;
  status: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export const SELECT_COLUMNS =
  "id, slug, entry_slug, title, version, file_size, license, extract_code, note, mirrors_json, download_count, status, sort_order, created_at, updated_at";

function normalizeStatus(raw: string): DownloadStatus {
  return raw === "active" ? "active" : "hidden";
}

export function toDownloadDto(row: DownloadRow): DownloadResourceDTO {
  return {
    id: Number(row.id),
    slug: row.slug,
    entrySlug: row.entry_slug ?? null,
    title: row.title,
    version: row.version ?? null,
    fileSize: row.file_size ?? null,
    license: row.license ?? null,
    extractCode: row.extract_code ?? null,
    note: row.note ?? null,
    mirrors: parseMirrorsJson(row.mirrors_json),
    downloadCount: Math.max(0, Number(row.download_count ?? 0)),
    status: normalizeStatus(row.status),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getDownloadById(
  db: RinD1Database,
  id: number,
  options?: { publicOnly?: boolean },
): Promise<DownloadResourceDTO | null> {
  if (!options?.publicOnly) {
    const row = await db
      .prepare(`SELECT ${SELECT_COLUMNS} FROM download_resources WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<DownloadRow>();
    return row ? toDownloadDto(row) : null;
  }
  const nowIso = new Date().toISOString();
  return withPublicVisibilityFallback(async (tier) => {
    const vis = buildPublicEntryVisibilityClause(tier, nowIso);
    const extraSql = vis.sql ? ` AND ${vis.sql}` : "";
    const row = await db
      .prepare(
        `SELECT ${SELECT_COLUMNS}
         FROM download_resources
         WHERE id = ? AND status = 'active'${extraSql}
         LIMIT 1`,
      )
      .bind(id, ...vis.binds)
      .first<DownloadRow>();
    return row ? toDownloadDto(row) : null;
  });
}

export async function getDownloadBySlug(
  db: RinD1Database,
  slug: string,
): Promise<DownloadResourceDTO | null> {
  const row = await db
    .prepare(`SELECT ${SELECT_COLUMNS} FROM download_resources WHERE slug = ? LIMIT 1`)
    .bind(slug)
    .first<DownloadRow>();
  return row ? toDownloadDto(row) : null;
}

export async function getActiveDownloadsBySlugs(
  db: RinD1Database,
  slugs: readonly string[],
): Promise<Map<string, DownloadResourceDTO>> {
  const unique = [...new Set(slugs.map((s) => s.trim()).filter(Boolean))];
  const map = new Map<string, DownloadResourceDTO>();
  if (unique.length === 0) return map;
  const placeholders = unique.map(() => "?").join(", ");
  const res = await db
    .prepare(
      `SELECT ${SELECT_COLUMNS}
       FROM download_resources
       WHERE status = 'active' AND slug IN (${placeholders})`,
    )
    .bind(...unique)
    .all<DownloadRow>();
  for (const row of res.results ?? []) {
    const dto = toDownloadDto(row);
    map.set(dto.slug, dto);
  }
  return map;
}

export async function listDownloads(
  db: RinD1Database,
  params: {
    page: number;
    pageSize: number;
    publicOnly?: boolean;
    status?: DownloadStatus | null;
    entrySlug?: string | null;
    query?: string;
  },
): Promise<PaginatedDownloadsResult> {
  const pageSize = Math.max(1, Math.min(50, Math.floor(params.pageSize)));
  const requestedPage = Math.max(1, Math.floor(params.page));
  const baseWhere: string[] = [];
  const baseBinds: (string | number)[] = [];

  if (params.publicOnly) {
    baseWhere.push("status = 'active'");
  } else if (params.status) {
    baseWhere.push("status = ?");
    baseBinds.push(params.status);
  }
  if (params.entrySlug) {
    baseWhere.push("entry_slug = ?");
    baseBinds.push(params.entrySlug);
  }
  if (params.query?.trim()) {
    baseWhere.push(
      "(title LIKE ? OR slug LIKE ? OR COALESCE(entry_slug, '') LIKE ? OR COALESCE(version, '') LIKE ?)",
    );
    const pattern = `%${params.query.trim()}%`;
    baseBinds.push(pattern, pattern, pattern, pattern);
  }

  const runQuery = async (where: readonly string[], binds: readonly (string | number)[]) => {
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const countRow = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM download_resources ${whereSql}`)
      .bind(...binds)
      .first<{ cnt: number }>();
    const total = Number(countRow?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * pageSize;

    const rowsRes = await db
      .prepare(
        `SELECT ${SELECT_COLUMNS}
         FROM download_resources ${whereSql}
         ORDER BY sort_order ASC, created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
      )
      .bind(...binds, pageSize, offset)
      .all<DownloadRow>();

    return {
      items: (rowsRes.results ?? []).map(toDownloadDto),
      total,
      page,
      pageSize,
    };
  };

  if (!params.publicOnly) {
    return runQuery(baseWhere, baseBinds);
  }

  const nowIso = new Date().toISOString();
  return withPublicVisibilityFallback(async (tier) => {
    const vis = buildPublicEntryVisibilityClause(tier, nowIso);
    const where = vis.sql ? [...baseWhere, vis.sql] : baseWhere;
    const binds = vis.binds.length > 0 ? [...baseBinds, ...vis.binds] : baseBinds;
    return runQuery(where, binds);
  });
}

export async function countPublicDownloads(db: RinD1Database): Promise<number> {
  const nowIso = new Date().toISOString();
  return withPublicVisibilityFallback(async (tier) => {
    const vis = buildPublicEntryVisibilityClause(tier, nowIso);
    const extraSql = vis.sql ? ` AND ${vis.sql}` : "";
    const row = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM download_resources WHERE status = 'active'${extraSql}`)
      .bind(...vis.binds)
      .first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  });
}

export async function getDownloadStatsByIds(
  db: RinD1Database,
  ids: readonly number[],
): Promise<DownloadStatsDTO[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(", ");
  const nowIso = new Date().toISOString();
  return withPublicVisibilityFallback(async (tier) => {
    const vis = buildPublicEntryVisibilityClause(tier, nowIso);
    const extraSql = vis.sql ? ` AND ${vis.sql}` : "";
    const res = await db
      .prepare(
        `SELECT id, download_count FROM download_resources
         WHERE status = 'active' AND id IN (${placeholders})${extraSql}`,
      )
      .bind(...ids, ...vis.binds)
      .all<{ id: number; download_count: number }>();
    return (res.results ?? []).map((row) => ({
      id: Number(row.id),
      downloadCount: Math.max(0, Number(row.download_count ?? 0)),
    }));
  });
}

export async function incrementDownloadCount(
  db: RinD1Database,
  id: number,
): Promise<DownloadStatsDTO | null> {
  const nowIso = new Date().toISOString();
  return withPublicVisibilityFallback(async (tier) => {
    const vis = buildPublicEntryVisibilityClause(tier, nowIso);
    const extraSql = vis.sql ? ` AND ${vis.sql}` : "";
    const row = await db
      .prepare(
        `UPDATE download_resources
         SET download_count = download_count + 1
         WHERE id = ? AND status = 'active'${extraSql}
         RETURNING id, download_count`,
      )
      .bind(id, ...vis.binds)
      .first<{ id: number; download_count: number }>();
    if (!row) return null;
    return {
      id: Number(row.id),
      downloadCount: Math.max(0, Number(row.download_count ?? 0)),
    };
  });
}

export {
  createDownload,
  deleteDownload,
  type SaveDownloadData,
  toggleDownloadStatus,
  updateDownload,
} from "./repository-write.ts";
