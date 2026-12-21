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
  const existing = await getDownloadById(db, id);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextSlug =
    input.slug !== undefined ? normalizeSlug(input.slug) || existing.slug : existing.slug;
  const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
  const nextEntrySlug =
    input.entrySlug !== undefined ? cleanNullableText(input.entrySlug) : existing.entrySlug;
  const nextVersion =
    input.version !== undefined ? cleanNullableText(input.version) : existing.version;
  const nextFileSize =
    input.fileSize !== undefined ? cleanNullableText(input.fileSize) : existing.fileSize;
  const nextLicense =
    input.license !== undefined ? cleanNullableText(input.license) : existing.license;
  const nextExtractCode =
    input.extractCode !== undefined ? cleanNullableText(input.extractCode) : existing.extractCode;
  const nextNote = input.note !== undefined ? cleanNullableText(input.note) : existing.note;
  const nextMirrors =
    input.mirrors !== undefined ? sanitizeMirrors(input.mirrors) : existing.mirrors;
  const nextStatus: DownloadStatus = input.status ?? existing.status;
  const nextSortOrder =
    input.sortOrder !== undefined && Number.isInteger(input.sortOrder)
      ? input.sortOrder
      : existing.sortOrder;

  const row = await db
    .prepare(
      `UPDATE download_resources
       SET slug = ?, entry_slug = ?, title = ?, version = ?, file_size = ?, license = ?, extract_code = ?, note = ?, mirrors_json = ?, status = ?, sort_order = ?, updated_at = ?
       WHERE id = ?
       RETURNING ${SELECT_COLUMNS}`,
    )
    .bind(
      nextSlug,
      nextEntrySlug,
      nextTitle,
      nextVersion,
      nextFileSize,
      nextLicense,
      nextExtractCode,
      nextNote,
      JSON.stringify(nextMirrors),
      nextStatus,
      nextSortOrder,
      now,
      id,
    )
    .first<DownloadRow>();
  return row ? toDownloadDto(row) : null;
}

export async function toggleDownloadStatus(
  db: RinD1Database,
  id: number,
): Promise<DownloadResourceDTO | null> {
  const existing = await getDownloadById(db, id);
  if (!existing) return null;
  const nextStatus: DownloadStatus = existing.status === "active" ? "hidden" : "active";
  return updateDownload(db, id, { status: nextStatus });
}

export async function deleteDownload(db: RinD1Database, id: number): Promise<string | null> {
  const row = await db
    .prepare("DELETE FROM download_resources WHERE id = ? RETURNING slug")
    .bind(id)
    .first<{ slug: string }>();
  return row?.slug ?? null;
}
