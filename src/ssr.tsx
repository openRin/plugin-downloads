/** @jsxImportSource @openrin/jsx */
import type { RinD1Database } from "@openrin/contracts";
import type { SsrNode } from "@openrin/jsx";
import {
  defineSsrPlugin,
  PROSE_EMBEDS_EXTRAS_KEY,
  type SsrLoadedProseEmbeds,
  type SsrPageDefinition,
} from "@openrin/plugin-kernel/ssr";
import type { RinTheme, ThemeSiteViewModel } from "@openrin/theme-sdk";
import { Column } from "@openrin/ui/ssr";
import {
  getDownloadsCopy,
  getDownloadsNavLabel,
  registerDownloadsPublicI18n,
} from "./i18n/public.ts";
import { buildDownloadsMirrorPathsForLocales, matchDownloadsPath } from "./lib/paths.ts";
import {
  DOWNLOADS_EXTRAS_KEY,
  DOWNLOADS_PLUGIN_ID,
  type DownloadResourceDTO,
  MAX_MIRROR_PAGES,
  PUBLIC_PAGE_SIZE,
} from "./lib/types.ts";
import { catchMissingDownloadsSchema } from "./migrations.ts";
import { findRelatedEntriesForDownloads } from "./server/related-entries.ts";
import {
  countPublicDownloads,
  type DownloadRow,
  getActiveDownloadsBySlugs,
  listDownloads,
  toDownloadDto,
} from "./server/repository.ts";
import { readDownloadsSettings, readDownloadsSettingsFromSiteHint } from "./server/settings.ts";
import { renderDownloadCard } from "./ssr/download-card.tsx";
import { type DownloadsPageData, renderDownloadsDirectory } from "./ssr/downloads-view.tsx";

registerDownloadsPublicI18n();

function readPermalinkFormatFromSite(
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

export interface MirrorPathsContext {
  readonly db: RinD1Database;
  readonly locales?: readonly string[];
  readonly defaultLocale?: string;
}

export type MirrorableSsrPageDefinition<TData> = SsrPageDefinition<TData> & {
  readonly pluginId?: string;
  readonly mirrorPaths?: (ctx: MirrorPathsContext) => Promise<string[]>;
};

export async function buildDownloadsMirrorPaths(ctx: MirrorPathsContext): Promise<string[]> {
  const settings = await readDownloadsSettings(ctx.db);
  if (!settings.showPublicPage) return [];
  const total = await catchMissingDownloadsSchema(
    () => countPublicDownloads(ctx.db),
    () => -1,
  );
  if (total < 0) return [];
  const totalPages = Math.min(
    MAX_MIRROR_PAGES,
    Math.max(1, Math.ceil(total / Math.max(1, PUBLIC_PAGE_SIZE))),
  );
  return buildDownloadsMirrorPathsForLocales(totalPages, ctx.locales, ctx.defaultLocale ?? "zh-CN");
}

function resolveRequestedPage(url: URL, params: Record<string, string>): number {
  const paramPage = Number(params.page);
  if (Number.isSafeInteger(paramPage) && paramPage > 1) return paramPage;
  const queryPage = Number(url.searchParams.get("page") ?? "1");
  return Number.isSafeInteger(queryPage) && queryPage > 0 ? queryPage : 1;
}

export const downloadsSsrPlugin = defineSsrPlugin({
  id: DOWNLOADS_PLUGIN_ID,
  inject: { required: ["ssr"] },
  apply(ctx) {
    const ssr = ctx.require("ssr");

    ctx.onDispose(
      ssr.addNavItem(
        (site) => {
          const settings = readDownloadsSettingsFromSiteHint(
            site as unknown as Record<string, unknown>,
          );
          if (settings?.showPublicPage !== true) return null;
          const s = site as unknown as ThemeSiteViewModel;
          const locale = typeof s.locale === "string" ? s.locale : "zh-CN";
          return {
            id: "downloads",
            label: getDownloadsNavLabel(locale),
            labelKey: "nav.downloads",
            path: "/downloads",
            activePatterns: [/^\/downloads(?:\/.*)?$/],
          };
        },
        { order: 37 },
      ),
    );

    ctx.onDispose(
      ssr.addProseEmbed("download", {
        async loadBatch({ db, keys }) {
          if (keys.length === 0) return new Map<string, DownloadResourceDTO>();
          return catchMissingDownloadsSchema(
            () => getActiveDownloadsBySlugs(db, keys),
            () => new Map<string, DownloadResourceDTO>(),
          );
        },
        render({ key, data, site, renderIsland }) {
          const resource =
            data instanceof Map ? (data.get(key) as DownloadResourceDTO | undefined) : undefined;
          if (!resource) return null;
          const locale =
            typeof (site as unknown as ThemeSiteViewModel).locale === "string"
              ? (site as unknown as ThemeSiteViewModel).locale
              : "zh-CN";
          return (
            <div class="rin-entry-downloads rin-embed-download" data-rin-downloads-group="">
              {renderDownloadCard(resource, locale)}
              {
                renderIsland({
                  name: "downloads:downloads",
                  hydrate: "idle",
                  props: { ids: [resource.id], locale },
                }) as SsrNode
              }
            </div>
          );
        },
      }),
    );

    ctx.onDispose(
      ssr.extendPageBatch("entry", ({ db, params }) => {
        const subQuery = typeof params.subQuery === "string" ? params.subQuery : undefined;
        const bindArgs = Array.isArray(params.bindArgs) ? params.bindArgs : undefined;
        if (!subQuery || !bindArgs) return null;

        return {
          statements: [
            db
              .prepare(
                `SELECT id, slug, entry_slug, title, version, file_size, license, extract_code, note, mirrors_json, download_count, status, sort_order, created_at, updated_at
                 FROM download_resources
                 WHERE status = 'active'
                   AND entry_slug = (SELECT e.slug FROM entries e WHERE e.id = ${subQuery} LIMIT 1)
                 ORDER BY sort_order ASC, created_at DESC, id DESC`,
              )
              .bind(...bindArgs),
          ],
          parse(results, state) {
            const rows = (results[0]?.results ?? []) as unknown as DownloadRow[];
            const resources = rows.map(toDownloadDto);
            const extras =
              state.extras && typeof state.extras === "object"
                ? (state.extras as Record<string, unknown>)
                : {};
            extras[DOWNLOADS_EXTRAS_KEY] = resources;
            state.extras = extras;
          },
        };
      }),
    );

    ctx.onDispose(
      ssr.addSlot(
        "entry:after-prose",
        ({ mode, site, model, renderIsland }) => {
          if (mode !== "entry") return null;
          const extras =
            model.extras && typeof model.extras === "object"
              ? (model.extras as Record<string, unknown>)
              : undefined;
          const rawResources = Array.isArray(extras?.[DOWNLOADS_EXTRAS_KEY])
            ? (extras[DOWNLOADS_EXTRAS_KEY] as DownloadResourceDTO[])
            : [];
          const embeddedSlugs = new Set(
            (extras?.[PROSE_EMBEDS_EXTRAS_KEY] as SsrLoadedProseEmbeds | undefined)?.keysByType
              ?.download ?? [],
          );
          const resources = rawResources.filter((r) => !embeddedSlugs.has(r.slug));
          if (resources.length === 0) return null;

          const siteView = site as unknown as ThemeSiteViewModel;
          const locale = typeof siteView.locale === "string" ? siteView.locale : "zh-CN";
          const ids = resources.map((r) => r.id);

          return (
            <Column gap={4} class="rin-entry-downloads" data-rin-downloads-group="">
              {resources.map((resource) => renderDownloadCard(resource, locale))}
              {
                renderIsland({
                  name: "downloads:downloads",
                  hydrate: "idle",
                  props: { ids, locale },
                }) as SsrNode
              }
            </Column>
          );
        },
        { order: -20 },
      ),
    );

    const downloadsPageDef: MirrorableSsrPageDefinition<DownloadsPageData> = {
      id: "downloads",
      pluginId: DOWNLOADS_PLUGIN_ID,
      mirrorPaths: buildDownloadsMirrorPaths,
      match: matchDownloadsPath,
      async load({ db, url, preloadedSite, locale: ctxLocale }, params) {
        const siteRec = preloadedSite as Record<string, unknown> | undefined;
        const settings =
          readDownloadsSettingsFromSiteHint(siteRec) ?? (await readDownloadsSettings(db));
        if (!settings.showPublicPage) return null;

        const page = resolveRequestedPage(url, params);
        const result = await catchMissingDownloadsSchema(
          () => listDownloads(db, { page, pageSize: PUBLIC_PAGE_SIZE, publicOnly: true }),
          () => ({ items: [], total: 0, page: 1, pageSize: PUBLIC_PAGE_SIZE }),
        );
        const locale =
          typeof ctxLocale === "string"
            ? ctxLocale
            : typeof siteRec?.locale === "string"
              ? siteRec.locale
              : "zh-CN";
        const defaultLocale =
          typeof siteRec?.defaultLocale === "string" ? siteRec.defaultLocale : locale;
        const permalinkFormat = readPermalinkFormatFromSite(siteRec);
        const relatedBySlug = await findRelatedEntriesForDownloads(db, result.items, {
          locale,
          defaultLocale,
          permalinkFormat,
        });
        return {
          data: { ...result, relatedBySlug },
          site: preloadedSite,
        };
      },
      render({ data, theme, site, render, slots, renderIsland }) {
        const t = theme as unknown as RinTheme;
        const s = site as unknown as ThemeSiteViewModel & { defaultLocale?: string };
        const pageData = data as DownloadsPageData;
        const locale = typeof s.locale === "string" ? s.locale : "zh-CN";
        const defaultLocale = typeof s.defaultLocale === "string" ? s.defaultLocale : locale;
        const copy = getDownloadsCopy(locale);
        const ids = pageData.items.map((r) => r.id);
        const islandNode =
          ids.length > 0
            ? (renderIsland({
                name: "downloads:downloads",
                hydrate: "idle",
                props: { ids, locale },
              }) as SsrNode)
            : undefined;
        const content = renderDownloadsDirectory(pageData, locale, islandNode, defaultLocale);

        if (t.Layout) {
          const Layout = t.Layout;
          return (
            <Layout
              site={s}
              render={render as never}
              headerActions={slots.headerActions as never}
              title={copy.title}
            >
              {content as SsrNode}
            </Layout>
          );
        }
        return content;
      },
    };

    ctx.onDispose(ssr.addPage<DownloadsPageData>(downloadsPageDef));
  },
});

export default downloadsSsrPlugin;
