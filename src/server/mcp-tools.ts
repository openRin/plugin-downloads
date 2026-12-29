import type { McpToolDefinition } from "@openrin/plugin-kernel/server";
import { isD1ReadOnlyOrQuotaError } from "@openrin/server/errors";
import { DOWNLOAD_PROVIDERS, isDownloadProvider } from "../lib/providers.ts";
import {
  ADMIN_PAGE_SIZE,
  DOWNLOADS_CACHE_SCOPE,
  type DownloadMirror,
  type DownloadStatus,
  isValidHttpUrl,
  MAX_EXTRACT_CODE_LENGTH,
  MAX_MIRRORS,
  normalizeSlug,
} from "../lib/types.ts";
import { catchMissingDownloadsSchema, ensureDownloadsTables } from "../migrations.ts";
import {
  createDownload,
  deleteDownload,
  getDownloadById,
  getDownloadBySlug,
  listDownloads,
  updateDownload,
} from "./repository.ts";

function parseStatusArg(raw: unknown): DownloadStatus | null {
  if (raw === "active" || raw === "hidden") return raw;
  return null;
}

function parseMirrorsArg(raw: unknown): { mirrors: DownloadMirror[]; error?: string } {
  if (!Array.isArray(raw)) return { mirrors: [], error: "mirrors must be a non-empty array" };
  const out: DownloadMirror[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") {
      return { mirrors: [], error: "Each mirror must be an object with label and url" };
    }
    const obj = entry as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    const url = typeof obj.url === "string" ? obj.url.trim() : "";
    if (!label) return { mirrors: [], error: "Each mirror requires a non-empty label" };
    if (!isValidHttpUrl(url)) {
      return { mirrors: [], error: `Invalid mirror URL (must be http/https): ${url}` };
    }
    const mirror: DownloadMirror = { label, url };
    if (typeof obj.extractCode === "string" && obj.extractCode.trim()) {
      mirror.extractCode = obj.extractCode.trim().slice(0, MAX_EXTRACT_CODE_LENGTH);
    }
    if (obj.provider !== undefined && obj.provider !== null) {
      if (!isDownloadProvider(obj.provider)) {
        return { mirrors: [], error: `Invalid mirror provider: ${String(obj.provider)}` };
      }
      mirror.provider = obj.provider;
    }
    out.push(mirror);
    if (out.length > MAX_MIRRORS) {
      return { mirrors: [], error: `At most ${MAX_MIRRORS} mirrors are allowed` };
    }
  }
  if (out.length === 0) return { mirrors: [], error: "At least one mirror is required" };
  return { mirrors: out };
}

function optionalStr(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== "string") return undefined;
  return raw.trim() || null;
}

export const DOWNLOADS_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "list_downloads",
    description: "List download resources with mirrors, metadata, and download counts.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "number", description: "1-based page number (default 1)" },
        pageSize: { type: "number", description: "Items per page (1-50, default 20)" },
        status: {
          type: "string",
          enum: ["active", "hidden"],
          description: "Optional visibility filter",
        },
        entrySlug: { type: "string", description: "Optional target entry slug filter" },
        q: { type: "string", description: "Optional search query" },
      },
    },
    mutating: false,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) return { data: { error: "Database unavailable" }, isError: true };
      const rawPage = Number(args.page ?? 1);
      const rawSize = Number(args.pageSize ?? ADMIN_PAGE_SIZE);
      const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
      const pageSize =
        Number.isFinite(rawSize) && rawSize > 0
          ? Math.min(50, Math.floor(rawSize))
          : ADMIN_PAGE_SIZE;
      const result = await catchMissingDownloadsSchema(
        () =>
          listDownloads(db, {
            page,
            pageSize,
            status: parseStatusArg(args.status),
            entrySlug: typeof args.entrySlug === "string" ? args.entrySlug.trim() || null : null,
            query: typeof args.q === "string" ? args.q : undefined,
          }),
        () => ({ items: [], total: 0, page, pageSize }),
      );
      return { data: result };
    },
  },
  {
    name: "upsert_download",
    description:
      "Create or update a download resource by id or slug. Validates all mirror URLs as http(s).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "number", description: "Existing resource ID to update" },
        slug: { type: "string", description: "Unique slug (used to match on upsert if provided)" },
        title: { type: "string", description: "Resource title (required when creating)" },
        entrySlug: { type: "string", description: "Optional post slug to embed after prose" },
        version: { type: "string", description: "Optional version label (e.g. v1.2.0)" },
        fileSize: { type: "string", description: "Optional file size (e.g. 24 MB)" },
        license: { type: "string", description: "Optional license (e.g. MIT)" },
        extractCode: { type: "string", description: "Optional extraction code" },
        note: { type: "string", description: "Optional short description note" },
        status: { type: "string", enum: ["active", "hidden"], description: "Visibility status" },
        sortOrder: { type: "number", description: "Ascending sort order (default 0)" },
        mirrors: {
          type: "array",
          minItems: 1,
          maxItems: MAX_MIRRORS,
          description:
            "Mirror link list (each item requires label and http(s) url; optional extractCode and provider)",
          items: {
            type: "object",
            required: ["label", "url"],
            properties: {
              label: { type: "string" },
              url: { type: "string" },
              extractCode: { type: "string" },
              provider: { type: "string", enum: [...DOWNLOAD_PROVIDERS] },
            },
          },
        },
      },
    },
    mutating: true,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) return { data: { error: "Database unavailable" }, isError: true };
      try {
        await ensureDownloadsTables(db);
      } catch (err) {
        if (isD1ReadOnlyOrQuotaError(err)) {
          return {
            data: { error: "Database write unavailable (read-only or quota exceeded)" },
            isError: true,
          };
        }
        throw err;
      }

      const rawId = args.id !== undefined ? Number(args.id) : undefined;
      const slugArg = typeof args.slug === "string" ? normalizeSlug(args.slug) : undefined;

      let targetId: number | undefined;
      if (rawId !== undefined) {
        if (!Number.isInteger(rawId) || rawId <= 0) {
          return { data: { error: "Invalid resource ID" }, isError: true };
        }
        targetId = rawId;
      } else if (slugArg) {
        const existingBySlug = await getDownloadBySlug(db, slugArg);
        if (existingBySlug) targetId = existingBySlug.id;
      }

      const mirrorsParsed = args.mirrors !== undefined ? parseMirrorsArg(args.mirrors) : undefined;
      if (mirrorsParsed?.error) {
        return { data: { error: mirrorsParsed.error }, isError: true };
      }

      const sortOrder =
        args.sortOrder !== undefined && Number.isInteger(Number(args.sortOrder))
          ? Number(args.sortOrder)
          : undefined;

      try {
        if (targetId !== undefined) {
          const existingBefore = await getDownloadById(db, targetId);
          if (!existingBefore) {
            return { data: { error: "Download resource not found" }, isError: true };
          }
          const updated = await updateDownload(db, targetId, {
            slug: slugArg || undefined,
            title: typeof args.title === "string" ? args.title.trim() || undefined : undefined,
            entrySlug: optionalStr(args.entrySlug),
            version: optionalStr(args.version),
            fileSize: optionalStr(args.fileSize),
            license: optionalStr(args.license),
            extractCode: optionalStr(args.extractCode),
            note: optionalStr(args.note),
            mirrors: mirrorsParsed?.mirrors,
            status: parseStatusArg(args.status) ?? undefined,
            sortOrder,
          });
          if (!updated) return { data: { error: "Download resource not found" }, isError: true };
          const cacheScope =
            updated.slug === existingBefore.slug
              ? `${DOWNLOADS_CACHE_SCOPE}|embed:download:${updated.slug}`
              : `${DOWNLOADS_CACHE_SCOPE}|embed:download`;
          return {
            data: { item: updated, action: "updated" },
            mutated: true,
            cacheScope,
          };
        }

        const title = typeof args.title === "string" ? args.title.trim() : "";
        if (!title) return { data: { error: "title is required when creating" }, isError: true };
        if (!mirrorsParsed) {
          return { data: { error: "mirrors is required when creating" }, isError: true };
        }

        const created = await createDownload(db, {
          slug: slugArg || undefined,
          title,
          entrySlug: optionalStr(args.entrySlug),
          version: optionalStr(args.version),
          fileSize: optionalStr(args.fileSize),
          license: optionalStr(args.license),
          extractCode: optionalStr(args.extractCode),
          note: optionalStr(args.note),
          mirrors: mirrorsParsed.mirrors,
          status: parseStatusArg(args.status) ?? "active",
          sortOrder: sortOrder ?? 0,
        });
        return {
          data: { item: created, action: "created" },
          mutated: true,
          cacheScope: `${DOWNLOADS_CACHE_SCOPE}|embed:download:${created.slug}`,
        };
      } catch (err) {
        if (isD1ReadOnlyOrQuotaError(err)) {
          return {
            data: { error: "Database write unavailable (read-only or quota exceeded)" },
            isError: true,
          };
        }
        throw err;
      }
    },
  },
  {
    name: "delete_download",
    description: "Delete a download resource by ID.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "number", description: "Download resource ID" },
      },
    },
    mutating: true,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) return { data: { error: "Database unavailable" }, isError: true };
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) {
        return { data: { error: "Invalid resource ID" }, isError: true };
      }
      try {
        await ensureDownloadsTables(db);
        const deletedSlug = await deleteDownload(db, id);
        if (!deletedSlug) return { data: { error: "Download resource not found" }, isError: true };
        return {
          data: { ok: true, id },
          mutated: true,
          cacheScope: `${DOWNLOADS_CACHE_SCOPE}|embed:download:${deletedSlug}`,
        };
      } catch (err) {
        if (isD1ReadOnlyOrQuotaError(err)) {
          return {
            data: { error: "Database write unavailable (read-only or quota exceeded)" },
            isError: true,
          };
        }
        throw err;
      }
    },
  },
];
