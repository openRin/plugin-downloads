/** @jsxImportSource @openrin/jsx */
import type { SsrNode } from "@openrin/jsx";
import { Column, Container, Surface, Text } from "@openrin/ui/ssr";
import { getDownloadsCopy } from "../i18n/public.ts";
import { buildDownloadsHref } from "../lib/paths.ts";
import type { DownloadResourceDTO, RelatedEntryLink } from "../lib/types.ts";
import { renderDownloadCard } from "./download-card.tsx";

export interface DownloadsPageData {
  items: DownloadResourceDTO[];
  total: number;
  page: number;
  pageSize: number;
  relatedBySlug?: Record<string, RelatedEntryLink[]>;
}

function formatTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ""));
}

export function renderDownloadsDirectory(
  data: DownloadsPageData,
  locale: string,
  islandNode?: SsrNode,
  defaultLocale?: string,
): SsrNode {
  const copy = getDownloadsCopy(locale);
  const totalPages = Math.max(1, Math.ceil(data.total / Math.max(1, data.pageSize)));

  return (
    <Container size="md">
      <Column gap={5} class="rin-downloads-page">
        <Column gap={1} class="rin-downloads-header">
          <Text as="h1" size="xl" weight="bold">
            {copy.title}
          </Text>
        </Column>

        {data.items.length === 0 ? (
          <Surface variant="bordered" padding="lg" class="rin-downloads-empty">
            <Column gap={2} align="center">
              <Text size="md" weight="medium">
                {copy.emptyTitle}
              </Text>
              <Text size="sm" tone="muted">
                {copy.emptyDesc}
              </Text>
            </Column>
          </Surface>
        ) : (
          <Column gap={4} class="rin-downloads-list">
            {data.items.map((item) =>
              renderDownloadCard(item, locale, data.relatedBySlug?.[item.slug]),
            )}
          </Column>
        )}

        {totalPages > 1 ? (
          <nav aria-label="Pagination" class="rin-downloads-pagination">
            <div class="rin-downloads-pagination-bar">
              {data.page > 1 ? (
                <a
                  href={buildDownloadsHref(data.page - 1, locale, defaultLocale)}
                  rel="prev"
                  class="rin-downloads-page-link rin-downloads-page-prev"
                >
                  {copy.prevPage}
                </a>
              ) : null}
              <Text size="xs" tone="muted" class="rin-downloads-page-info">
                {formatTemplate(copy.pageInfo, { page: data.page, totalPages })}
              </Text>
              {data.page < totalPages ? (
                <a
                  href={buildDownloadsHref(data.page + 1, locale, defaultLocale)}
                  rel="next"
                  class="rin-downloads-page-link rin-downloads-page-next"
                >
                  {copy.nextPage}
                </a>
              ) : null}
            </div>
          </nav>
        ) : null}

        {islandNode ?? null}
      </Column>
    </Container>
  );
}
