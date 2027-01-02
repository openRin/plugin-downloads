export type PublicVisibilityTier =
  "full" | "entries_full" | "entries_password_only" | "downloads_only";

// Only surface published, publicly listed, and non-password-protected entries on public routes.
export const PUBLIC_ENTRY_VISIBILITY_SQL =
  "e.status = 'published' AND e.listed = 1 AND e.password_hash IS NULL AND (e.published_at IS NULL OR e.published_at <= ?)";

const MISSING_ENTRY_EMBEDS_RE = /no such table:\s*(?:main\.)?entry_embeds\b/i;
const MISSING_ENTRIES_TABLE_RE = /no such table:\s*(?:main\.)?entries\b/i;
const MISSING_ENTRIES_COL_RE =
  /no such column:\s*(?:e\.)?(?:status|listed|published_at|password_hash)\b/i;

export interface VisibilityClause {
  readonly sql: string;
  readonly binds: readonly string[];
}

export function buildPublicEntryVisibilityClause(
  tier: PublicVisibilityTier,
  nowIso: string,
  tableName = "download_resources",
): VisibilityClause {
  if (tier === "downloads_only") {
    return { sql: "", binds: [] };
  }
  if (tier === "entries_password_only") {
    return {
      sql: `(
        ${tableName}.entry_slug IS NULL
        OR TRIM(${tableName}.entry_slug) = ''
        OR EXISTS (
          SELECT 1 FROM entries e
          WHERE e.slug = ${tableName}.entry_slug
            AND e.password_hash IS NULL
        )
      )`,
      binds: [],
    };
  }
  if (tier === "entries_full") {
    return {
      sql: `(
        ${tableName}.entry_slug IS NULL
        OR TRIM(${tableName}.entry_slug) = ''
        OR EXISTS (
          SELECT 1 FROM entries e
          WHERE e.slug = ${tableName}.entry_slug
            AND ${PUBLIC_ENTRY_VISIBILITY_SQL}
        )
      )`,
      binds: [nowIso],
    };
  }
  return {
    sql: `(
      (
        ${tableName}.entry_slug IS NOT NULL
        AND TRIM(${tableName}.entry_slug) != ''
        AND EXISTS (
          SELECT 1 FROM entries e
          WHERE e.slug = ${tableName}.entry_slug
            AND ${PUBLIC_ENTRY_VISIBILITY_SQL}
        )
      )
      OR (
        (${tableName}.entry_slug IS NULL OR TRIM(${tableName}.entry_slug) = '')
        AND (
          NOT EXISTS (
            SELECT 1 FROM entry_embeds ee
            WHERE ee.embed_type = 'download' AND ee.embed_key = ${tableName}.slug
          )
          OR EXISTS (
            SELECT 1 FROM entry_embeds ee
            JOIN entries e ON e.id = ee.entry_id
            WHERE ee.embed_type = 'download' AND ee.embed_key = ${tableName}.slug
              AND ${PUBLIC_ENTRY_VISIBILITY_SQL}
          )
        )
      )
    )`,
    binds: [nowIso, nowIso],
  };
}

/**
 * Steps down public-entry visibility predicates only when `entries` or `entry_embeds`
 * tables/columns are absent in isolated plugin schemas; missing `download_resources` errors still throw.
 */
export async function withPublicVisibilityFallback<T>(
  run: (tier: PublicVisibilityTier) => Promise<T>,
): Promise<T> {
  let tier: PublicVisibilityTier = "full";
  while (true) {
    try {
      return await run(tier);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? "");
      if (tier === "full" && MISSING_ENTRY_EMBEDS_RE.test(msg)) {
        tier = "entries_full";
        continue;
      }
      if ((tier === "full" || tier === "entries_full") && MISSING_ENTRIES_COL_RE.test(msg)) {
        tier = "entries_password_only";
        continue;
      }
      if (tier === "entries_password_only" && MISSING_ENTRIES_COL_RE.test(msg)) {
        tier = "downloads_only";
        continue;
      }
      if (tier !== "downloads_only" && MISSING_ENTRIES_TABLE_RE.test(msg)) {
        tier = "downloads_only";
        continue;
      }
      throw err;
    }
  }
}
