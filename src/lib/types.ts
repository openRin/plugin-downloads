import { type InferOutput, v } from "@openrin/contracts";
import { DOWNLOAD_PROVIDERS, type DownloadProvider, isDownloadProvider } from "./providers.ts";

export const DOWNLOADS_PLUGIN_ID = "downloads";
export const DOWNLOADS_CACHE_SCOPE = "plugin:downloads";
export const DOWNLOADS_EXTRAS_KEY = "downloads";
export const DOWNLOADS_SETTINGS_KEY = "downloads.settings";

export interface DownloadsSettings {
  showPublicPage: boolean;
}

export const DEFAULT_DOWNLOADS_SETTINGS: DownloadsSettings = {
  showPublicPage: false,
};

export interface RelatedEntryLink {
  entryId: number;
  slug: string;
  title: string;
  href: string;
}

export const MAX_MIRRORS = 12;
export const MAX_TITLE_LENGTH = 160;
export const MAX_SLUG_LENGTH = 80;
export const MAX_ENTRY_SLUG_LENGTH = 160;
export const MAX_VERSION_LENGTH = 48;
export const MAX_FILE_SIZE_LENGTH = 48;
export const MAX_LICENSE_LENGTH = 64;
export const MAX_EXTRACT_CODE_LENGTH = 64;
export const MAX_NOTE_LENGTH = 400;
export const MAX_MIRROR_LABEL_LENGTH = 64;
export const MAX_MIRROR_URL_LENGTH = 2048;

export const PUBLIC_PAGE_SIZE = 10;
export const MAX_PUBLIC_PAGE_SIZE = 50;
export const ADMIN_PAGE_SIZE = 20;
export const MAX_MIRROR_PAGES = 20;
export const MAX_STATS_BATCH_IDS = 50;

export const HTTP_URL_RE = /^https?:\/\//i;

export type DownloadStatus = "active" | "hidden";

export interface DownloadMirror {
  label: string;
  url: string;
  extractCode?: string | null;
  provider?: DownloadProvider | null;
}

export interface DownloadResourceDTO {
  id: number;
  slug: string;
  entrySlug: string | null;
  title: string;
  version: string | null;
  fileSize: string | null;
  license: string | null;
  extractCode: string | null;
  note: string | null;
  mirrors: DownloadMirror[];
  downloadCount: number;
  status: DownloadStatus;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadStatsDTO {
  id: number;
  downloadCount: number;
}

export interface PaginatedDownloadsResult {
  items: DownloadResourceDTO[];
  total: number;
  page: number;
  pageSize: number;
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_MIRROR_URL_LENGTH) return false;
  if (!HTTP_URL_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      parsed.hostname.length > 0 &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export function parseMirrorsJson(raw: string | null | undefined): DownloadMirror[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: DownloadMirror[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as Record<string, unknown>;
      const label = typeof candidate.label === "string" ? candidate.label.trim() : "";
      const url = typeof candidate.url === "string" ? candidate.url.trim() : "";
      if (!label || !isValidHttpUrl(url)) continue;
      const rawCode = typeof candidate.extractCode === "string" ? candidate.extractCode.trim() : "";
      const extractCode = rawCode ? rawCode.slice(0, MAX_EXTRACT_CODE_LENGTH) : undefined;
      const provider = isDownloadProvider(candidate.provider) ? candidate.provider : undefined;
      const entry: DownloadMirror = {
        label: label.slice(0, MAX_MIRROR_LABEL_LENGTH),
        url,
      };
      if (extractCode) entry.extractCode = extractCode;
      if (provider) entry.provider = provider;
      out.push(entry);
      if (out.length >= MAX_MIRRORS) break;
    }
    return out;
  } catch {
    return [];
  }
}

const optionalNullableText = (max: number) =>
  v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(max))));

export const DownloadsSettingsSchema = v.object({
  showPublicPage: v.boolean(),
});

export function parseDownloadsSettings(raw: unknown): DownloadsSettings {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw) as unknown;
    } catch {
      return { ...DEFAULT_DOWNLOADS_SETTINGS };
    }
  }
  if (!obj || typeof obj !== "object") {
    return { ...DEFAULT_DOWNLOADS_SETTINGS };
  }
  const candidate = obj as Record<string, unknown>;
  return {
    showPublicPage: candidate.showPublicPage === true,
  };
}

export const DownloadStatusSchema = v.picklist(["active", "hidden"]);

export const DownloadMirrorSchema = v.object({
  label: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_MIRROR_LABEL_LENGTH)),
  url: v.pipe(
    v.string(),
    v.trim(),
    v.minLength(8),
    v.maxLength(MAX_MIRROR_URL_LENGTH),
    v.check(isValidHttpUrl, "Mirror URL must start with http:// or https://"),
  ),
  extractCode: optionalNullableText(MAX_EXTRACT_CODE_LENGTH),
  provider: v.optional(v.nullable(v.picklist(DOWNLOAD_PROVIDERS))),
});

export const CreateDownloadSchema = v.object({
  slug: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(MAX_SLUG_LENGTH))),
  entrySlug: optionalNullableText(MAX_ENTRY_SLUG_LENGTH),
  title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_TITLE_LENGTH)),
  version: optionalNullableText(MAX_VERSION_LENGTH),
  fileSize: optionalNullableText(MAX_FILE_SIZE_LENGTH),
  license: optionalNullableText(MAX_LICENSE_LENGTH),
  extractCode: optionalNullableText(MAX_EXTRACT_CODE_LENGTH),
  note: optionalNullableText(MAX_NOTE_LENGTH),
  mirrors: v.pipe(v.array(DownloadMirrorSchema), v.minLength(1), v.maxLength(MAX_MIRRORS)),
  status: v.optional(DownloadStatusSchema),
  sortOrder: v.optional(v.pipe(v.number(), v.integer(), v.minValue(-10000), v.maxValue(100000))),
});

export const UpdateDownloadSchema = v.object({
  slug: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_SLUG_LENGTH))),
  entrySlug: optionalNullableText(MAX_ENTRY_SLUG_LENGTH),
  title: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_TITLE_LENGTH))),
  version: optionalNullableText(MAX_VERSION_LENGTH),
  fileSize: optionalNullableText(MAX_FILE_SIZE_LENGTH),
  license: optionalNullableText(MAX_LICENSE_LENGTH),
  extractCode: optionalNullableText(MAX_EXTRACT_CODE_LENGTH),
  note: optionalNullableText(MAX_NOTE_LENGTH),
  mirrors: v.optional(
    v.pipe(v.array(DownloadMirrorSchema), v.minLength(1), v.maxLength(MAX_MIRRORS)),
  ),
  status: v.optional(DownloadStatusSchema),
  sortOrder: v.optional(v.pipe(v.number(), v.integer(), v.minValue(-10000), v.maxValue(100000))),
});

export type CreateDownloadInput = InferOutput<typeof CreateDownloadSchema>;
export type UpdateDownloadInput = InferOutput<typeof UpdateDownloadSchema>;

export function normalizeSlug(raw: string): string {
  const ascii = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]+/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii.slice(0, MAX_SLUG_LENGTH);
}

export function generateDownloadSlug(title: string): string {
  const base = normalizeSlug(title).slice(0, 40);
  const rand = crypto.getRandomValues(new Uint8Array(4));
  let suffix = "";
  for (let i = 0; i < rand.length; i += 1) {
    suffix += rand[i]!.toString(16).padStart(2, "0");
  }
  return base ? `${base}-${suffix}` : `download-${suffix}`;
}

export function cleanNullableText(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}
