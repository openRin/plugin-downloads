import type { RinD1Database } from "@openrin/contracts";
import {
  DEFAULT_DOWNLOADS_SETTINGS,
  DOWNLOADS_SETTINGS_KEY,
  type DownloadsSettings,
  parseDownloadsSettings,
} from "../lib/types.ts";

function isMissingSiteSettingsError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /no such table:\s*site_settings/i.test(msg);
}

export async function readDownloadsSettings(db: RinD1Database): Promise<DownloadsSettings> {
  try {
    const row = await db
      .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
      .bind(DOWNLOADS_SETTINGS_KEY)
      .first<{ value_json?: string }>();
    if (!row?.value_json) return { ...DEFAULT_DOWNLOADS_SETTINGS };
    const parsed = JSON.parse(row.value_json) as unknown;
    return parseDownloadsSettings(parsed);
  } catch (err) {
    if (isMissingSiteSettingsError(err) || err instanceof SyntaxError) {
      return { ...DEFAULT_DOWNLOADS_SETTINGS };
    }
    throw err;
  }
}

export async function writeDownloadsSettings(
  db: RinD1Database,
  patch: Partial<DownloadsSettings>,
): Promise<DownloadsSettings> {
  const previous = await readDownloadsSettings(db);
  const next = parseDownloadsSettings({
    showPublicPage: patch.showPublicPage ?? previous.showPublicPage,
  });

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO site_settings (key, value_json, is_public, updated_at)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         is_public = 1,
         updated_at = excluded.updated_at`,
    )
    .bind(DOWNLOADS_SETTINGS_KEY, JSON.stringify(next), now)
    .run();

  return next;
}

export function readDownloadsSettingsFromSiteHint(
  siteLike: Record<string, unknown> | null | undefined,
): DownloadsSettings | null {
  if (!siteLike || typeof siteLike !== "object") return null;
  const publicSettings = siteLike.publicSettings;
  if (!publicSettings || typeof publicSettings !== "object") return null;
  const raw = (publicSettings as Record<string, unknown>)[DOWNLOADS_SETTINGS_KEY];
  if (raw === undefined) return null;
  return parseDownloadsSettings(raw);
}
