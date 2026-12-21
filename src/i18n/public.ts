import { registerTranslations } from "@openrin/i18n";

const PUBLIC_EN = {
  nav: {
    downloads: "Downloads",
  },
  downloads: {
    title: "Downloads",
    subtitle: "Published releases, tools, and resource packages",
    downloadsCount: "{count} downloads",
    sizeLabel: "Size",
    licenseLabel: "License",
    extractCodeLabel: "Code",
    noExtractCode: "No code",
    copyCode: "Copy",
    copiedCode: "Copied",
    copyFailed: "Copy failed",
    emptyTitle: "No downloads yet",
    emptyDesc: "Published download resources will appear here once added.",
    prevPage: "Previous",
    nextPage: "Next",
    pageInfo: "Page {page} / {totalPages}",
    relatedEntry: "Featured in",
  },
} as const;

const PUBLIC_ZH_CN = {
  nav: {
    downloads: "下载",
  },
  downloads: {
    title: "资源下载",
    subtitle: "已发布的工具、安装包与常用资源目录",
    downloadsCount: "{count} 次下载",
    sizeLabel: "大小",
    licenseLabel: "协议",
    extractCodeLabel: "提取码",
    noExtractCode: "免提取码",
    copyCode: "复制",
    copiedCode: "已复制",
    copyFailed: "复制失败",
    emptyTitle: "暂无下载资源",
    emptyDesc: "发布资源后将展示在这里。",
    prevPage: "上一页",
    nextPage: "下一页",
    pageInfo: "第 {page} / {totalPages} 页",
    relatedEntry: "相关文章",
  },
} as const;

const PUBLIC_ZH_TW = {
  nav: {
    downloads: "下載",
  },
  downloads: {
    title: "資源下載",
    subtitle: "已發佈的工具、安裝包與常用資源目錄",
    downloadsCount: "{count} 次下載",
    sizeLabel: "大小",
    licenseLabel: "授權",
    extractCodeLabel: "提取碼",
    noExtractCode: "免提取碼",
    copyCode: "複製",
    copiedCode: "已複製",
    copyFailed: "複製失敗",
    emptyTitle: "尚無下載資源",
    emptyDesc: "發佈資源後將顯示於此。",
    prevPage: "上一頁",
    nextPage: "下一頁",
    pageInfo: "第 {page} / {totalPages} 頁",
    relatedEntry: "相關文章",
  },
} as const;

const PUBLIC_JA = {
  nav: {
    downloads: "配布",
  },
  downloads: {
    title: "ダウンロード",
    subtitle: "公開中のリリース・ツール・リソース一覧",
    downloadsCount: "{count} 回ダウンロード",
    sizeLabel: "サイズ",
    licenseLabel: "ライセンス",
    extractCodeLabel: "コード",
    noExtractCode: "コード不要",
    copyCode: "コピー",
    copiedCode: "コピー済み",
    copyFailed: "コピー失敗",
    emptyTitle: "配布リソースはまだありません",
    emptyDesc: "公開されたダウンロードリソースがここに表示されます。",
    prevPage: "前へ",
    nextPage: "次へ",
    pageInfo: "{page} / {totalPages} ページ",
    relatedEntry: "関連記事",
  },
} as const;

let registered = false;

export function registerDownloadsPublicI18n(): void {
  if (registered) return;
  registered = true;
  registerTranslations("en", PUBLIC_EN);
  registerTranslations("zh-CN", PUBLIC_ZH_CN);
  registerTranslations("zh-TW", PUBLIC_ZH_TW);
  registerTranslations("ja", PUBLIC_JA);
}

export function getDownloadsCopy(locale: string) {
  switch (locale) {
    case "en":
      return PUBLIC_EN.downloads;
    case "zh-TW":
      return PUBLIC_ZH_TW.downloads;
    case "ja":
      return PUBLIC_JA.downloads;
    default:
      return PUBLIC_ZH_CN.downloads;
  }
}

export function getDownloadsNavLabel(locale: string): string {
  switch (locale) {
    case "en":
      return PUBLIC_EN.nav.downloads;
    case "zh-TW":
      return PUBLIC_ZH_TW.nav.downloads;
    case "ja":
      return PUBLIC_JA.nav.downloads;
    default:
      return PUBLIC_ZH_CN.nav.downloads;
  }
}
