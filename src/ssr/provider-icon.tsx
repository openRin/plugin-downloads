/** @jsxImportSource @openrin/jsx */
import { jsx, type SsrNode } from "@openrin/jsx";
import { Icon } from "@openrin/ui/ssr";
import { Cloud, Download, Send, Zap } from "lucide";
import {
  type LucideProviderIconName,
  PROVIDER_ICON_DEFS,
  PROVIDER_LUCIDE_ICONS,
} from "../lib/provider-icons.ts";
import type { DownloadProvider } from "../lib/providers.ts";

const LUCIDE_ICONS: Readonly<Record<LucideProviderIconName, typeof Cloud>> = {
  download: Download,
  zap: Zap,
  send: Send,
  cloud: Cloud,
};

export interface ProviderIconProps {
  provider: DownloadProvider;
  size?: number;
}

export function ProviderIcon({ provider, size = 16 }: ProviderIconProps): SsrNode {
  const def = PROVIDER_ICON_DEFS[provider];
  if (def) {
    if (def.mode === "stroke") {
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width={size}
          height={size}
          viewBox={def.viewBox}
          fill="none"
          stroke="currentColor"
          stroke-width={def.strokeWidth ?? 2}
          stroke-linecap="round"
          stroke-linejoin="round"
          class="rin-download-provider-svg"
          aria-hidden="true"
        >
          {def.elements.map(([tag, attrs]) => jsx(tag, attrs))}
        </svg>
      );
    }

    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox={def.viewBox}
        fill="currentColor"
        class="rin-download-provider-svg"
        aria-hidden="true"
      >
        {def.elements.map(([tag, attrs]) => jsx(tag, attrs))}
      </svg>
    );
  }

  const lucideName = PROVIDER_LUCIDE_ICONS[provider] ?? "cloud";
  return <Icon icon={LUCIDE_ICONS[lucideName]} size={size} class="rin-download-provider-svg" />;
}
