/** @jsxImportSource @openrin/jsx */
import type { SsrNode } from "@openrin/jsx";
import { Column, Icon, Row, Surface, Text } from "@openrin/ui/ssr";
import { Copy, Download, ExternalLink, FileText, HardDrive, KeyRound, Scale } from "lucide";
import { getDownloadsCopy } from "../i18n/public.ts";
import { getProviderMeta, resolveMirrorProvider } from "../lib/providers.ts";
import { type DownloadResourceDTO, isValidHttpUrl, type RelatedEntryLink } from "../lib/types.ts";
import { ProviderIcon } from "./provider-icon.tsx";

function formatCount(tpl: string, count: number): string {
  return tpl.replace("{count}", String(Math.max(0, count)));
}

export function renderDownloadCard(
  resource: DownloadResourceDTO,
  locale: string,
  relatedEntries?: readonly RelatedEntryLink[],
): SsrNode {
  const copy = getDownloadsCopy(locale);
  const safeMirrors = resource.mirrors.filter((m) => isValidHttpUrl(m.url));
  const countLabel = formatCount(copy.downloadsCount, resource.downloadCount);
  const hasMirrorCodes = safeMirrors.some((m) => Boolean(m.extractCode?.trim()));
  const showLegacyCodeBar = !hasMirrorCodes && Boolean(resource.extractCode?.trim());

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
            {resource.version ? <span class="rin-download-version">{resource.version}</span> : null}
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

        {showLegacyCodeBar ? (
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
              data-extract-code={resource.extractCode ?? ""}
              data-rin-island-trigger="downloads:downloads"
              aria-label={`${copy.copyCode} ${copy.extractCodeLabel}`}
            >
              <Icon icon={Copy} size={12} />
              <span data-rin-download-copy-label="">{copy.copyCode}</span>
            </button>
          </Row>
        ) : null}

        {safeMirrors.length > 0 ? (
          <div class="rin-download-mirrors-grid">
            {safeMirrors.map((mirror, idx) => {
              const provider = resolveMirrorProvider(mirror);
              const meta = getProviderMeta(provider);
              const mirrorCode = mirror.extractCode?.trim() || "";

              return (
                <div
                  key={`${resource.id}-m-${idx}`}
                  class="rin-download-mirror-tile"
                  data-provider={provider}
                >
                  <a
                    href={mirror.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="rin-download-mirror-link"
                    data-rin-download-link=""
                    data-download-id={String(resource.id)}
                    data-rin-island-trigger="downloads:downloads"
                  >
                    <span
                      class="rin-download-provider-badge"
                      data-provider={provider}
                      style={`--dl-brand: ${meta.brandColor}`}
                      aria-hidden="true"
                    >
                      <ProviderIcon provider={provider} size={16} />
                    </span>
                    <span class="rin-download-mirror-label">{mirror.label}</span>
                    <span class="rin-download-mirror-action" aria-hidden="true">
                      <Icon icon={provider === "direct" ? Download : ExternalLink} size={13} />
                    </span>
                  </a>

                  {hasMirrorCodes ? (
                    mirrorCode ? (
                      <div class="rin-download-mirror-code-bar">
                        <span class="rin-download-mirror-code-meta">
                          <span class="rin-download-mirror-code-label">
                            {copy.extractCodeLabel}
                          </span>
                          <code class="rin-download-extract-code">{mirrorCode}</code>
                        </span>
                        <button
                          type="button"
                          class="rin-download-copy-btn"
                          data-rin-download-copy=""
                          data-extract-code={mirrorCode}
                          data-rin-island-trigger="downloads:downloads"
                          aria-label={`${copy.copyCode} ${mirror.label} ${copy.extractCodeLabel}`}
                        >
                          <Icon icon={Copy} size={12} />
                          <span data-rin-download-copy-label="">{copy.copyCode}</span>
                        </button>
                      </div>
                    ) : (
                      <div class="rin-download-mirror-code-bar is-empty">
                        <span class="rin-download-mirror-no-code">{copy.noExtractCode}</span>
                      </div>
                    )
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}

        {relatedEntries && relatedEntries.length > 0 ? (
          <div class="rin-download-related">
            <span class="rin-download-related-label">
              <Icon icon={FileText} size={13} />
              <span>{copy.relatedEntry}</span>
            </span>
            <div class="rin-download-related-links">
              {relatedEntries.map((entry) => (
                <a key={entry.entryId} href={entry.href} class="rin-download-related-link">
                  {entry.title}
                </a>
              ))}
            </div>
          </div>
        ) : null}

        {hasMirrorCodes || showLegacyCodeBar ? (
          <span class="rin-download-sr-only" data-rin-download-live="" aria-live="polite" />
        ) : null}
      </Column>
    </Surface>
  );
}
