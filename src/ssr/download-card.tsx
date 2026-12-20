/** @jsxImportSource @openrin/jsx */
import type { SsrNode } from "@openrin/jsx";
import { Column, Icon, Row, Surface, Text } from "@openrin/ui/ssr";
import { Copy, Download, ExternalLink, HardDrive, KeyRound, Scale } from "lucide";
import { getDownloadsCopy } from "../i18n/public.ts";
import { type DownloadResourceDTO, isValidHttpUrl } from "../lib/types.ts";

function formatCount(tpl: string, count: number): string {
  return tpl.replace("{count}", String(Math.max(0, count)));
}

export function renderDownloadCard(resource: DownloadResourceDTO, locale: string): SsrNode {
  const copy = getDownloadsCopy(locale);
  const safeMirrors = resource.mirrors.filter((m) => isValidHttpUrl(m.url));
  const countLabel = formatCount(copy.downloadsCount, resource.downloadCount);

  return (
    <Surface
      key={resource.id}
      as="section"
      variant="bordered"
      padding="md"
      class="rin-download-card"
      data-rin-download=""
      data-download-id={String(resource.id)}
      data-download-count-tpl={copy.downloadsCount}
      data-copy-label={copy.copyCode}
      data-copied-label={copy.copiedCode}
      data-copy-failed-label={copy.copyFailed}
      aria-labelledby={`rin-download-title-${resource.id}`}
    >
      <Column gap={3}>
        <Row align="start" justify="between" gap={3} wrap class="rin-download-header">
          <Row align="center" gap={2} wrap class="rin-download-heading">
            <h3 id={`rin-download-title-${resource.id}`} class="rin-download-title">
              {resource.title}
            </h3>
            {resource.version ? (
              <span class="rin-download-version">{resource.version}</span>
            ) : null}
          </Row>

          <span class="rin-download-counter">
            <Icon icon={Download} size={13} />
            <span data-rin-download-count="">{countLabel}</span>
          </span>
        </Row>

        {resource.fileSize || resource.license ? (
          <Row align="center" gap={3} wrap class="rin-download-meta">
            {resource.fileSize ? (
              <span class="rin-download-meta-item">
                <Icon icon={HardDrive} size={13} />
                <span>{resource.fileSize}</span>
              </span>
            ) : null}
            {resource.license ? (
              <span class="rin-download-meta-item">
                <Icon icon={Scale} size={13} />
                <span>{resource.license}</span>
              </span>
            ) : null}
          </Row>
        ) : null}

        {resource.note ? (
          <Text as="p" size="sm" tone="muted" class="rin-download-note">
            {resource.note}
          </Text>
        ) : null}

        {resource.extractCode ? (
          <Row align="center" gap={2} wrap class="rin-download-extract">
            <span class="rin-download-extract-label">
              <Icon icon={KeyRound} size={13} />
              <span>{copy.extractCodeLabel}</span>
            </span>
            <code class="rin-download-extract-code">{resource.extractCode}</code>
            <button
              type="button"
              class="rin-download-copy-btn"
              data-rin-download-copy=""
              data-extract-code={resource.extractCode}
              data-rin-island-trigger="downloads:downloads"
              aria-label={`${copy.copyCode} ${copy.extractCodeLabel}`}
            >
              <Icon icon={Copy} size={12} />
              <span data-rin-download-copy-label="">{copy.copyCode}</span>
            </button>
            <span class="rin-download-sr-only" data-rin-download-live="" aria-live="polite" />
          </Row>
        ) : null}

        {safeMirrors.length > 0 ? (
          <Row align="center" gap={2} wrap class="rin-download-mirrors">
            {safeMirrors.map((mirror, idx) => (
              <a
                key={`${resource.id}-m-${idx}`}
                href={mirror.url}
                target="_blank"
                rel="noopener noreferrer"
                class={
                  idx === 0
                    ? "rin-download-mirror rin-download-mirror-primary"
                    : "rin-download-mirror"
                }
                data-rin-download-link=""
                data-download-id={String(resource.id)}
                data-rin-island-trigger="downloads:downloads"
              >
                <Icon icon={idx === 0 ? Download : ExternalLink} size={13} />
                <span>{mirror.label}</span>
              </a>
            ))}
          </Row>
        ) : null}
      </Column>
    </Surface>
  );
}
