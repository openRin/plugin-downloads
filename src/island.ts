export interface DownloadsIslandProps {
  ids?: number[];
  locale?: string;
}

export interface DownloadStatsPayload {
  id: number;
  downloadCount: number;
}

function formatCount(template: string, count: number): string {
  return template.replace("{count}", String(Math.max(0, count)));
}

export function applyDownloadCountToCard(card: HTMLElement, count: number): void {
  const el = card.querySelector<HTMLElement>("[data-rin-download-count]");
  if (!el) return;
  const tpl = card.dataset.downloadCountTpl ?? "{count} downloads";
  el.textContent = formatCount(tpl, count);
}

export async function hydrateDownloadStats(
  ids: readonly number[],
  onItems: (items: DownloadStatsPayload[]) => void,
  fetchFn?: typeof fetch,
): Promise<boolean> {
  const uniqueIds = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (uniqueIds.length === 0) return false;
  const fetcher = fetchFn ?? globalThis.fetch;
  if (typeof fetcher !== "function") return false;
  try {
    const res = await fetcher(`/api/v1/downloads/stats?ids=${uniqueIds.join(",")}`, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { items?: DownloadStatsPayload[] };
    if (!Array.isArray(data?.items)) return false;
    onItems(data.items);
    return true;
  } catch {
    return false;
  }
}

export function sendDownloadHit(
  id: number,
  options: {
    onUpdated?: (count: number) => void;
    fetchFn?: typeof fetch;
    sendBeaconFn?: (url: string, data?: BodyInit | null) => boolean;
  } = {},
): void {
  if (!Number.isInteger(id) || id <= 0) return;
  const endpoint = `/api/v1/downloads/${id}/hit`;
  const fetcher = options.fetchFn ?? globalThis.fetch;

  if (typeof fetcher === "function") {
    void fetcher(endpoint, {
      method: "POST",
      keepalive: true,
      headers: { Accept: "application/json" },
    })
      .then(async (res) => {
        if (!res.ok || !options.onUpdated) return;
        const data = (await res.json().catch(() => null)) as { downloadCount?: number } | null;
        if (data && typeof data.downloadCount === "number" && Number.isFinite(data.downloadCount)) {
          options.onUpdated(Math.max(0, data.downloadCount));
        }
      })
      .catch(() => {
        const beacon =
          options.sendBeaconFn ??
          (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function"
            ? navigator.sendBeacon.bind(navigator)
            : undefined);
        beacon?.(endpoint, null);
      });
    return;
  }

  const beacon =
    options.sendBeaconFn ??
    (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function"
      ? navigator.sendBeacon.bind(navigator)
      : undefined);
  beacon?.(endpoint, null);
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function bindDownloadCard(card: HTMLElement): void {
  if (card.dataset.downloadBound === "1") return;
  card.dataset.downloadBound = "1";

  const copyButtons = card.querySelectorAll<HTMLButtonElement>("[data-rin-download-copy]");
  for (const copyBtn of copyButtons) {
    let resetTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
    copyBtn.addEventListener("click", () => {
      const code = copyBtn.dataset.extractCode ?? "";
      if (!code) return;
      const labelEl = copyBtn.querySelector<HTMLElement>("[data-rin-download-copy-label]");
      const liveEl = card.querySelector<HTMLElement>("[data-rin-download-live]");
      const defaultLabel = card.dataset.copyLabel ?? "Copy";
      const copiedLabel = card.dataset.copiedLabel ?? "Copied";
      const failedLabel = card.dataset.copyFailedLabel ?? "Copy failed";

      void copyToClipboard(code).then((ok) => {
        const message = ok ? copiedLabel : failedLabel;
        copyBtn.dataset.copied = ok ? "true" : "false";
        if (labelEl) labelEl.textContent = message;
        if (liveEl) liveEl.textContent = message;
        if (resetTimer !== undefined) globalThis.clearTimeout(resetTimer);
        resetTimer = globalThis.setTimeout(() => {
          copyBtn.dataset.copied = "false";
          if (labelEl) labelEl.textContent = defaultLabel;
          if (liveEl) liveEl.textContent = "";
          resetTimer = undefined;
        }, 1800);
      });
    });
  }

  const links = card.querySelectorAll<HTMLAnchorElement>("[data-rin-download-link]");
  for (const link of links) {
    link.addEventListener("click", () => {
      const id = Number(link.dataset.downloadId ?? card.dataset.downloadId);
      sendDownloadHit(id, {
        onUpdated(nextCount) {
          applyDownloadCountToCard(card, nextCount);
        },
      });
    });
  }
}

export async function mountDownloadsIsland(
  root: HTMLElement,
  props: DownloadsIslandProps = {},
): Promise<void> {
  const scope =
    root.closest<HTMLElement>("[data-rin-downloads-group], .rin-downloads-page") ?? document;
  const cards = Array.from(scope.querySelectorAll<HTMLElement>("[data-rin-download]"));
  if (cards.length === 0) return;

  const cardsById = new Map<number, HTMLElement>();
  const ids: number[] = [];
  for (const card of cards) {
    bindDownloadCard(card);
    const id = Number(card.dataset.downloadId);
    if (Number.isInteger(id) && id > 0) {
      cardsById.set(id, card);
      ids.push(id);
    }
  }

  const targetIds = props.ids && props.ids.length > 0 ? props.ids : ids;
  await hydrateDownloadStats(targetIds, (items) => {
    for (const item of items) {
      const card = cardsById.get(item.id);
      if (card) applyDownloadCountToCard(card, item.downloadCount);
    }
  });
}

export default mountDownloadsIsland;
