import type { RinD1Database } from "@openrin/contracts";
import { isDownloadProvider } from "../lib/providers.ts";
import {
  cleanNullableText,
  type DownloadMirror,
  type DownloadResourceDTO,
  type DownloadStatus,
  generateDownloadSlug,
  isValidHttpUrl,
  MAX_EXTRACT_CODE_LENGTH,
  MAX_MIRROR_LABEL_LENGTH,
  MAX_MIRRORS,
  normalizeSlug,
} from "../lib/types.ts";
import { type DownloadRow, getDownloadById, SELECT_COLUMNS, toDownloadDto } from "./repository.ts";

export interface SaveDownloadData {
  slug?: string;
  entrySlug?: string | null;
  title?: string;
  version?: string | null;
  fileSize?: string | null;
  license?: string | null;
  extractCode?: string | null;
  note?: string | null;
  mirrors?: readonly DownloadMirror[];
  status?: DownloadStatus;
  sortOrder?: number;
}

function sanitizeMirrors(mirrors: readonly DownloadMirror[]): DownloadMirror[] {
  const out: DownloadMirror[] = [];
  for (const m of mirrors) {
    const label = m.label.trim().slice(0, MAX_MIRROR_LABEL_LENGTH);
    const url = m.url.trim();
    if (!label || !isValidHttpUrl(url)) continue;
    const rawCode = typeof m.extractCode === "string" ? m.extractCode.trim() : "";
    const entry: DownloadMirror = { label, url };
    if (rawCode) entry.extractCode = rawCode.slice(0, MAX_EXTRACT_CODE_LENGTH);
    if (isDownloadProvider(m.provider)) entry.provider = m.provider;
    out.push(entry);
    if (out.length >= MAX_MIRRORS) break;
  }
  return out;
}

export async function createDownload(
  db: RinD1Database,
  input: SaveDownloadData & { title: string; mirrors: readonly DownloadMirror[] },
): Promise<DownloadResourceDTO> {
  const now = new Date().toISOString();
  const title = input.title.trim();
  const cleanSlug = input.slug?.trim()
    ? normalizeSlug(input.slug) || generateDownloadSlug(title)
    : generateDownloadSlug(title);
  const mirrors = sanitizeMirrors(input.mirrors);
  const status: DownloadStatus = input.status === "hidden" ? "hidden" : "active";
  const sortOrder = Number.isInteger(input.sortOrder) ? (input.sortOrder as number) : 0;

  const row = await db
    .prepare(
      `INSERT INTO download_resources
         (slug, entry_slug, title, version, file_size, license, extract_code, note, mirrors_json, download_count, status, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
       RETURNING ${SELECT_COLUMNS}`,
    )
    .bind(
      cleanSlug,
      cleanNullableText(input.entrySlug),
      title,
      cleanNullableText(input.version),
      cleanNullableText(input.fileSize),
      cleanNullableText(input.license),
      cleanNullableText(input.extractCode),
      cleanNullableText(input.note),
      JSON.stringify(mirrors),
      status,
      sortOrder,
      now,
      now,
    )
    .first<DownloadRow>();
  return toDownloadDto(row!);
}

export async function updateDownload(
  db: RinD1Database,
  id: number,
  input: SaveDownloadData,
): Promise<DownloadResourceDTO | null> {
  const now = new Date().toISOString();
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (input.slug !== undefined) {
    const cleaned = normalizeSlug(input.slug);
    if (cleaned) {
      sets.push("slug = ?");
      binds.push(cleaned);
    }
  }
  if (input.title !== undefined) {
    sets.push("title = ?");
    binds.push(input.title.trim());
  }
  if (input.entrySlug !== undefined) {
    sets.push("entry_slug = ?");
    binds.push(cleanNullableText(input.entrySlug));
  }
  if (input.version !== undefined) {
    sets.push("version = ?");
    binds.push(cleanNullableText(input.version));
  }
  if (input.fileSize !== undefined) {
    sets.push("file_size = ?");
    binds.push(cleanNullableText(input.fileSize));
  }
  if (input.license !== undefined) {
    sets.push("license = ?");
    binds.push(cleanNullableText(input.license));
  }
  if (input.extractCode !== undefined) {
    sets.push("extract_code = ?");
    binds.push(cleanNullableText(input.extractCode));
  }
  if (input.note !== undefined) {
    sets.push("note = ?");
    binds.push(cleanNullableText(input.note));
  }
  if (input.mirrors !== undefined) {
    sets.push("mirrors_json = ?");
    binds.push(JSON.stringify(sanitizeMirrors(input.mirrors)));
  }
  if (input.status !== undefined) {
    sets.push("status = ?");
    binds.push(input.status === "active" ? "active" : "hidden");
  }
  if (input.sortOrder !== undefined && Number.isInteger(input.sortOrder)) {
    sets.push("sort_order = ?");
    binds.push(input.sortOrder);
  }
  if (sets.length === 0) {
    return getDownloadById(db, id);
  }
  sets.push("updated_at = ?");
  binds.push(now, id);

  const row = await db
    .prepare(
      `UPDATE download_resources
       SET ${sets.join(", ")}
       WHERE id = ?
       RETURNING ${SELECT_COLUMNS}`,
    )
    .bind(...binds)
    .first<DownloadRow>();
  return row ? toDownloadDto(row) : null;
}

export async function toggleDownloadStatus(
  db: RinD1Database,
  id: number,
): Promise<DownloadResourceDTO | null> {
  const now = new Date().toISOString();
  const row = await db
    .prepare(
      `UPDATE download_resources
       SET status = CASE WHEN status = 'active' THEN 'hidden' ELSE 'active' END, updated_at = ?
       WHERE id = ?
       RETURNING ${SELECT_COLUMNS}`,
    )
    .bind(now, id)
    .first<DownloadRow>();
  return row ? toDownloadDto(row) : null;
}

export async function deleteDownload(db: RinD1Database, id: number): Promise<string | null> {
  const row = await db
    .prepare("DELETE FROM download_resources WHERE id = ? RETURNING slug")
    .bind(id)
    .first<{ slug: string }>();
  return row?.slug ?? null;
}
