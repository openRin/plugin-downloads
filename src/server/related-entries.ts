import type { RinD1Database } from "@openrin/contracts";
import type { SupportedLocale } from "@openrin/contracts/lite";
import { buildLocalizedPath, normalizeLocaleTag } from "@openrin/i18n/routing";
import type { DownloadResourceDTO, RelatedEntryLink } from "../lib/types.ts";

const MAX_RELATED_PER_DOWNLOAD = 5;
const DEFAULT_PERMALINK_FORMAT = "/posts/:slug";
// Only surface published, publicly listed, and non-password-protected entries on /downloads.
const PUBLIC_ENTRY_VISIBILITY_SQL =
  "e.status = 'published' AND e.listed = 1 AND e.password_hash IS NULL AND (e.published_at IS NULL OR e.published_at <= ?)";

export function readPermalinkFormatFromSite(
  siteLike: Record<string, unknown> | undefined,
): string | undefined {
  const pub = siteLike?.publicSettings;
  if (!pub || typeof pub !== "object") return undefined;
  const raw = (pub as Record<string, unknown>)["entries.config"];
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw) as unknown;
    } catch {
      return undefined;
    }
  }
  if (!obj || typeof obj !== "object") return undefined;
  const fmt = (obj as Record<string, unknown>).postPermalinkFormat;
  return typeof fmt === "string" && fmt.trim() ? fmt.trim() : undefined;
}

interface EntryMetaRow {
  embed_key?: string;
  id: number;
  slug: string;
  type: string;
  published_at: string | null;
  created_at: string;
}

interface TranslationTitleRow {
  entry_id: number;
  locale: string;
  title: string;
  sort_order: number;
}

function isMissingTableError(err: unknown, tables: readonly string[]): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return tables.some((t) => new RegExp(`no such table:\\s*${t}\\b`, "i").test(msg));
}

function formatPermalink(
  entry: Pick<EntryMetaRow, "id" | "slug" | "type" | "published_at" | "created_at">,
  permalinkFormat: string,
): string {
  if (entry.type === "page") return `/${entry.slug}`;
  const fmt = permalinkFormat.trim() || DEFAULT_PERMALINK_FORMAT;
  const dateRaw = entry.published_at ?? entry.created_at ?? "";
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateRaw);
  const year = dateMatch?.[1] ?? "1970";
  const month = dateMatch?.[2] ?? "01";
  const day = dateMatch?.[3] ?? "01";
  const resolved = fmt
    .replaceAll(":slug", entry.slug)
    .replaceAll(":id", String(entry.id))
    .replaceAll(":year", year)
    .replaceAll(":month", month)
    .replaceAll(":day", day);
  return resolved.startsWith("/") ? resolved : `/${resolved}`;
}

function localizeEntryHref(path: string, locale: string, defaultLocale: string): string {
  const normLocale = normalizeLocaleTag(locale);
  const normDefault = normalizeLocaleTag(defaultLocale);
  if (normLocale && normDefault) {
    return buildLocalizedPath(path, normLocale as SupportedLocale, normDefault as SupportedLocale);
  }
  if (!locale || !defaultLocale || locale.toLowerCase() === defaultLocale.toLowerCase()) {
    return path;
  }
  return `/${locale.trim().toLowerCase()}${path}`;
}

function pickBestTitle(
  rows: readonly TranslationTitleRow[],
  locale: string,
  defaultLocale: string,
  fallbackSlug: string,
): string {
  if (rows.length === 0) return fallbackSlug;
  const normLocale = normalizeLocaleTag(locale) ?? locale;
  const normDefault = normalizeLocaleTag(defaultLocale) ?? defaultLocale;
  const exact = rows.find((r) => (normalizeLocaleTag(r.locale) ?? r.locale) === normLocale);
  if (exact?.title.trim()) return exact.title.trim();
  const def = rows.find((r) => (normalizeLocaleTag(r.locale) ?? r.locale) === normDefault);
  if (def?.title.trim()) return def.title.trim();
  const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order);
  return sorted[0]?.title.trim() || fallbackSlug;
}

export async function findRelatedEntriesForDownloads(
  db: RinD1Database,
  items: readonly Pick<DownloadResourceDTO, "slug" | "entrySlug">[],
  options: {
    locale: string;
    defaultLocale: string;
    permalinkFormat?: string;
  },
): Promise<Record<string, RelatedEntryLink[]>> {
  if (items.length === 0) return {};

  const nowIso = new Date().toISOString();
  const downloadSlugs = [...new Set(items.map((i) => i.slug).filter(Boolean))];
  const linksByDownload = new Map<string, Map<number, EntryMetaRow>>();
  const allEntryIds = new Set<number>();

  const recordMatch = (downloadSlug: string, entry: EntryMetaRow): void => {
    const entryId = Number(entry.id);
    if (!Number.isFinite(entryId) || entryId <= 0) return;
    let bucket = linksByDownload.get(downloadSlug);
    if (!bucket) {
      bucket = new Map();
      linksByDownload.set(downloadSlug, bucket);
    }
    if (!bucket.has(entryId)) {
      bucket.set(entryId, { ...entry, id: entryId });
      allEntryIds.add(entryId);
    }
  };

  if (downloadSlugs.length > 0) {
    const placeholders = downloadSlugs.map(() => "?").join(", ");
    try {
      const res = await db
        .prepare(
          `SELECT ee.embed_key, e.id, e.slug, e.type, e.published_at, e.created_at
           FROM entry_embeds ee
           JOIN entries e ON e.id = ee.entry_id
           WHERE ee.embed_type = 'download'
             AND ee.embed_key IN (${placeholders})
             AND ${PUBLIC_ENTRY_VISIBILITY_SQL}`,
        )
        .bind(...downloadSlugs, nowIso)
        .all<EntryMetaRow>();
      for (const row of res.results ?? []) {
        if (row.embed_key) recordMatch(row.embed_key, row);
      }
    } catch (err) {
      if (!isMissingTableError(err, ["entry_embeds", "entries"])) throw err;
    }
  }

  const legacyByEntrySlug = new Map<string, string[]>();
  for (const item of items) {
    const es = item.entrySlug?.trim();
    if (!es) continue;
    const list = legacyByEntrySlug.get(es) ?? [];
    list.push(item.slug);
    legacyByEntrySlug.set(es, list);
  }

  if (legacyByEntrySlug.size > 0) {
    const entrySlugs = [...legacyByEntrySlug.keys()];
    const placeholders = entrySlugs.map(() => "?").join(", ");
    try {
      const res = await db
        .prepare(
          `SELECT e.id, e.slug, e.type, e.published_at, e.created_at
           FROM entries e
           WHERE e.slug IN (${placeholders})
             AND ${PUBLIC_ENTRY_VISIBILITY_SQL}`,
        )
        .bind(...entrySlugs, nowIso)
        .all<EntryMetaRow>();
      for (const row of res.results ?? []) {
        for (const dlSlug of legacyByEntrySlug.get(row.slug) ?? []) {
          recordMatch(dlSlug, row);
        }
      }
    } catch (err) {
      if (!isMissingTableError(err, ["entries"])) throw err;
    }
  }

  if (allEntryIds.size === 0) return {};

  const titlesByEntryId = new Map<number, TranslationTitleRow[]>();
  const entryIds = [...allEntryIds];
  const idPlaceholders = entryIds.map(() => "?").join(", ");
  try {
    const trRes = await db
      .prepare(
        `SELECT entry_id, locale, title, sort_order
         FROM entry_translations
         WHERE entry_id IN (${idPlaceholders})
         ORDER BY sort_order ASC, id ASC`,
      )
      .bind(...entryIds)
      .all<TranslationTitleRow>();
    for (const row of trRes.results ?? []) {
      const eid = Number(row.entry_id);
      const bucket = titlesByEntryId.get(eid) ?? [];
      bucket.push(row);
      titlesByEntryId.set(eid, bucket);
    }
  } catch (err) {
    if (!isMissingTableError(err, ["entry_translations"])) throw err;
  }

  const permalinkFormat = options.permalinkFormat ?? DEFAULT_PERMALINK_FORMAT;
  const out: Record<string, RelatedEntryLink[]> = {};
  for (const [dlSlug, entryMap] of linksByDownload) {
    const links: RelatedEntryLink[] = [];
    for (const entry of entryMap.values()) {
      const title = pickBestTitle(
        titlesByEntryId.get(entry.id) ?? [],
        options.locale,
        options.defaultLocale,
        entry.slug,
      );
      const rawPath = formatPermalink(entry, permalinkFormat);
      const href = localizeEntryHref(rawPath, options.locale, options.defaultLocale);
      links.push({
        entryId: entry.id,
        slug: entry.slug,
        title,
        href,
      });
      if (links.length >= MAX_RELATED_PER_DOWNLOAD) break;
    }
    if (links.length > 0) out[dlSlug] = links;
  }
  return out;
}
