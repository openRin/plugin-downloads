export const DOWNLOAD_PROVIDERS = [
  "direct",
  "baidu",
  "aliyun",
  "pan123",
  "quark",
  "lanzou",
  "ctfile",
  "github",
  "weiyun",
  "cloud189",
  "yunpan360",
  "uc",
  "wenshushu",
  "gdrive",
  "onedrive",
  "mega",
  "other",
] as const;

export type DownloadProvider = (typeof DOWNLOAD_PROVIDERS)[number];

export interface DownloadProviderLabels {
  readonly "zh-CN": string;
  readonly "zh-TW": string;
  readonly en: string;
  readonly ja: string;
}

export interface DownloadProviderMeta {
  readonly id: DownloadProvider;
  readonly brandColor: string;
  readonly monogram: string | null;
  readonly icon: "download" | "cloud" | null;
  readonly defaultLabels: DownloadProviderLabels;
}

const PROVIDER_SET: ReadonlySet<string> = new Set(DOWNLOAD_PROVIDERS);

const PROVIDER_META: Readonly<Record<DownloadProvider, DownloadProviderMeta>> = {
  direct: {
    id: "direct",
    brandColor: "#475569",
    monogram: null,
    icon: "download",
    defaultLabels: { "zh-CN": "本地下载", "zh-TW": "本地下載", en: "Direct", ja: "直接ダウンロード" },
  },
  baidu: {
    id: "baidu",
    brandColor: "#0662f6",
    monogram: "度",
    icon: null,
    defaultLabels: { "zh-CN": "百度云盘", "zh-TW": "百度網盤", en: "Baidu Pan", ja: "Baidu Pan" },
  },
  aliyun: {
    id: "aliyun",
    brandColor: "#6366f1",
    monogram: "阿",
    icon: null,
    defaultLabels: { "zh-CN": "阿里云盘", "zh-TW": "阿里雲盤", en: "Aliyun Drive", ja: "Aliyun Drive" },
  },
  pan123: {
    id: "pan123",
    brandColor: "#2f6bff",
    monogram: "123",
    icon: null,
    defaultLabels: { "zh-CN": "123盘", "zh-TW": "123盤", en: "123Pan", ja: "123Pan" },
  },
  quark: {
    id: "quark",
    brandColor: "#6d28d9",
    monogram: "夸",
    icon: null,
    defaultLabels: { "zh-CN": "夸克网盘", "zh-TW": "誇克網盤", en: "Quark", ja: "Quark" },
  },
  lanzou: {
    id: "lanzou",
    brandColor: "#ea580c",
    monogram: "蓝",
    icon: null,
    defaultLabels: { "zh-CN": "蓝奏云", "zh-TW": "藍奏雲", en: "Lanzou", ja: "Lanzou" },
  },
  ctfile: {
    id: "ctfile",
    brandColor: "#0284c7",
    monogram: "城",
    icon: null,
    defaultLabels: { "zh-CN": "城通网盘", "zh-TW": "城通網盤", en: "CTFile", ja: "CTFile" },
  },
  github: {
    id: "github",
    brandColor: "#24292f",
    monogram: "GH",
    icon: null,
    defaultLabels: { "zh-CN": "GitHub", "zh-TW": "GitHub", en: "GitHub", ja: "GitHub" },
  },
  weiyun: {
    id: "weiyun",
    brandColor: "#0284c7",
    monogram: "微",
    icon: null,
    defaultLabels: { "zh-CN": "腾讯微云", "zh-TW": "騰訊微雲", en: "Weiyun", ja: "Weiyun" },
  },
  cloud189: {
    id: "cloud189",
    brandColor: "#1d4ed8",
    monogram: "翼",
    icon: null,
    defaultLabels: { "zh-CN": "天翼云盘", "zh-TW": "天翼雲盤", en: "Cloud189", ja: "Cloud189" },
  },
  yunpan360: {
    id: "yunpan360",
    brandColor: "#16a34a",
    monogram: "360",
    icon: null,
    defaultLabels: { "zh-CN": "360网盘", "zh-TW": "360網盤", en: "360 Yunpan", ja: "360 Yunpan" },
  },
  uc: {
    id: "uc",
    brandColor: "#d97706",
    monogram: "UC",
    icon: null,
    defaultLabels: { "zh-CN": "UC网盘", "zh-TW": "UC網盤", en: "UC Drive", ja: "UC Drive" },
  },
  wenshushu: {
    id: "wenshushu",
    brandColor: "#4f46e5",
    monogram: "文",
    icon: null,
    defaultLabels: { "zh-CN": "文叔叔", "zh-TW": "文叔叔", en: "Wenshushu", ja: "Wenshushu" },
  },
  gdrive: {
    id: "gdrive",
    brandColor: "#1a73e8",
    monogram: "GD",
    icon: null,
    defaultLabels: { "zh-CN": "Google Drive", "zh-TW": "Google Drive", en: "Google Drive", ja: "Google Drive" },
  },
  onedrive: {
    id: "onedrive",
    brandColor: "#0078d4",
    monogram: "OD",
    icon: null,
    defaultLabels: { "zh-CN": "OneDrive", "zh-TW": "OneDrive", en: "OneDrive", ja: "OneDrive" },
  },
  mega: {
    id: "mega",
    brandColor: "#d9272e",
    monogram: "M",
    icon: null,
    defaultLabels: { "zh-CN": "MEGA", "zh-TW": "MEGA", en: "MEGA", ja: "MEGA" },
  },
  other: {
    id: "other",
    brandColor: "#64748b",
    monogram: null,
    icon: "cloud",
    defaultLabels: { "zh-CN": "其他网盘", "zh-TW": "其他網盤", en: "Cloud Drive", ja: "クラウド" },
  },
};

function matchesHost(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

const HOST_RULES: ReadonlyArray<{
  readonly provider: DownloadProvider;
  readonly match: (host: string) => boolean;
}> = [
  { provider: "baidu", match: (h) => matchesHost(h, "pan.baidu.com") || matchesHost(h, "yun.baidu.com") },
  { provider: "aliyun", match: (h) => matchesHost(h, "alipan.com") || matchesHost(h, "aliyundrive.com") },
  {
    provider: "pan123",
    match: (h) =>
      matchesHost(h, "123pan.com") ||
      matchesHost(h, "123684.com") ||
      matchesHost(h, "123865.com") ||
      matchesHost(h, "123912.com") ||
      matchesHost(h, "123pan.cn"),
  },
  { provider: "quark", match: (h) => matchesHost(h, "pan.quark.cn") },
  {
    provider: "lanzou",
    match: (h) => /(?:^|\.)lanzou[a-z0-9-]*\.[a-z]{2,}$/.test(h) || matchesHost(h, "woozooo.com"),
  },
  { provider: "ctfile", match: (h) => matchesHost(h, "ctfile.com") || matchesHost(h, "pipipan.com") },
  {
    provider: "github",
    match: (h) => matchesHost(h, "github.com") || matchesHost(h, "githubusercontent.com"),
  },
  { provider: "weiyun", match: (h) => matchesHost(h, "weiyun.com") },
  { provider: "cloud189", match: (h) => matchesHost(h, "cloud.189.cn") },
  { provider: "yunpan360", match: (h) => matchesHost(h, "yunpan.360.cn") },
  { provider: "uc", match: (h) => matchesHost(h, "drive.uc.cn") },
  { provider: "wenshushu", match: (h) => matchesHost(h, "wenshushu.cn") || matchesHost(h, "ws28.cn") },
  { provider: "gdrive", match: (h) => matchesHost(h, "drive.google.com") },
  { provider: "onedrive", match: (h) => matchesHost(h, "1drv.ms") || matchesHost(h, "onedrive.live.com") },
  { provider: "mega", match: (h) => matchesHost(h, "mega.nz") || matchesHost(h, "mega.co.nz") },
];

const LABEL_RULES: ReadonlyArray<{
  readonly provider: DownloadProvider;
  readonly pattern: RegExp;
}> = [
  { provider: "baidu", pattern: /百度|baidu/i },
  { provider: "aliyun", pattern: /阿里|alipan|aliyun/i },
  { provider: "pan123", pattern: /123/ },
  { provider: "quark", pattern: /夸克|誇克|quark/i },
  { provider: "lanzou", pattern: /蓝奏|藍奏|lanzou/i },
  { provider: "ctfile", pattern: /城通|ctfile/i },
  { provider: "github", pattern: /github/i },
  { provider: "weiyun", pattern: /微云|微雲|weiyun/i },
  { provider: "cloud189", pattern: /天翼|cloud189/i },
  { provider: "yunpan360", pattern: /360/ },
  { provider: "uc", pattern: /(?:^|[^a-z])uc(?:[^a-z]|$)|uc网盘|uc網盤|uc盘|uc盤/i },
  { provider: "wenshushu", pattern: /文叔叔|wenshushu/i },
  { provider: "gdrive", pattern: /google\s*drive|gdrive|谷歌网盘|谷歌雲盤|谷歌云盘/i },
  { provider: "onedrive", pattern: /onedrive/i },
  { provider: "mega", pattern: /\bmega\b/i },
  { provider: "direct", pattern: /本地|直链|直鏈|direct|local/i },
];

export function isDownloadProvider(raw: unknown): raw is DownloadProvider {
  return typeof raw === "string" && PROVIDER_SET.has(raw);
}

export function detectDownloadProvider(url: string, label?: string): DownloadProvider {
  const trimmedUrl = url.trim();
  if (trimmedUrl) {
    try {
      const host = new URL(trimmedUrl).hostname.toLowerCase();
      for (const rule of HOST_RULES) {
        if (rule.match(host)) return rule.provider;
      }
    } catch {
      // Ignore malformed URLs and fall back to label keywords
    }
  }

  const trimmedLabel = label?.trim() ?? "";
  if (trimmedLabel) {
    for (const rule of LABEL_RULES) {
      if (rule.pattern.test(trimmedLabel)) return rule.provider;
    }
  }

  return "direct";
}

export function getProviderMeta(provider: DownloadProvider): DownloadProviderMeta {
  return PROVIDER_META[provider];
}

export function getProviderDefaultLabel(provider: DownloadProvider, locale: string): string {
  const labels = PROVIDER_META[provider].defaultLabels;
  switch (locale) {
    case "zh-TW":
      return labels["zh-TW"];
    case "en":
      return labels.en;
    case "ja":
      return labels.ja;
    default:
      return labels["zh-CN"];
  }
}

export function resolveMirrorProvider(mirror: {
  readonly url: string;
  readonly label?: string;
  readonly provider?: DownloadProvider | null;
}): DownloadProvider {
  if (mirror.provider && isDownloadProvider(mirror.provider)) {
    return mirror.provider;
  }
  return detectDownloadProvider(mirror.url, mirror.label);
}
