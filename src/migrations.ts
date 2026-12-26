import type { RinD1Database } from "@openrin/contracts";
import type { PluginMigration } from "@openrin/plugin-kernel/server";

const INIT_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS download_resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  entry_slug TEXT,
  title TEXT NOT NULL,
  version TEXT,
  file_size TEXT,
  license TEXT,
  extract_code TEXT,
  note TEXT,
  mirrors_json TEXT NOT NULL DEFAULT '[]',
  download_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS idx_download_resources_status_sort ON download_resources (status, sort_order ASC, created_at DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_download_resources_entry_slug ON download_resources (entry_slug, status, sort_order ASC)`,
] as const;

export const DOWNLOADS_OWNED_TABLES = ["download_resources"] as const;

export const DOWNLOADS_MIGRATIONS: readonly PluginMigration[] = [
  {
    name: "0001_init_downloads",
    ownedTables: DOWNLOADS_OWNED_TABLES,
    sql: `${INIT_STATEMENTS.join(";\n")};`,
  },
];

const ensuredDbs = new WeakSet<object>();
const inFlightEnsures = new WeakMap<object, Promise<void>>();

async function runEnsure(db: RinD1Database): Promise<void> {
  if (typeof db.batch === "function") {
    await db.batch(INIT_STATEMENTS.map((sql) => db.prepare(sql)));
  } else {
    for (const sql of INIT_STATEMENTS) {
      await db.prepare(sql).run();
    }
  }
  ensuredDbs.add(db);
}

export async function ensureDownloadsTables(db: RinD1Database): Promise<void> {
  if (ensuredDbs.has(db)) return;
  const existing = inFlightEnsures.get(db);
  if (existing) return existing;
  const task = runEnsure(db).finally(() => {
    inFlightEnsures.delete(db);
  });
  inFlightEnsures.set(db, task);
  return task;
}

export function isMissingDownloadsSchemaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /no such (?:table|column)/i.test(msg);
}

export async function catchMissingDownloadsSchema<T>(
  fn: () => Promise<T>,
  onMissing: () => T,
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingDownloadsSchemaError(err)) throw err;
    return onMissing();
  }
}

export async function withDownloadsSchema<T>(db: RinD1Database, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingDownloadsSchemaError(err)) throw err;
    await ensureDownloadsTables(db);
    return fn();
  }
}

export default DOWNLOADS_MIGRATIONS;
