import type { SupportedLocale } from "@openrin/contracts/lite";
import type { AssertExactFlatKeys } from "@openrin/i18n";
import { registerServerErrors } from "@openrin/i18n/errors";

const ERRORS_EN = {
  "downloads.invalidPayload": "Invalid download resource payload",
  "downloads.invalidId": "Invalid download resource ID",
  "downloads.notFound": "Download resource not found",
  "downloads.duplicateSlug": "A download resource with this slug already exists",
  "downloads.invalidMirrorUrl": "Every mirror URL must be a valid http:// or https:// URL",
} as const;

export type DownloadsServerErrorKey = keyof typeof ERRORS_EN;

const ERRORS_ZH_CN = {
  "downloads.invalidPayload": "下载资源参数无效",
  "downloads.invalidId": "无效的下载资源 ID",
  "downloads.notFound": "未找到该下载资源",
  "downloads.duplicateSlug": "已存在相同 Slug 的下载资源",
  "downloads.invalidMirrorUrl": "每个镜像链接都必须是有效的 http:// 或 https:// 地址",
} as const;

const ERRORS_ZH_TW = {
  "downloads.invalidPayload": "下載資源參數無效",
  "downloads.invalidId": "無效的下載資源 ID",
  "downloads.notFound": "找不到該下載資源",
  "downloads.duplicateSlug": "已存在相同 Slug 的下載資源",
  "downloads.invalidMirrorUrl": "每個鏡像連結都必須是有效的 http:// 或 https:// 位址",
} as const;

const ERRORS_JA = {
  "downloads.invalidPayload": "ダウンロードリソースのパラメータが無効です",
  "downloads.invalidId": "無効なダウンロードリソース ID です",
  "downloads.notFound": "ダウンロードリソースが見つかりません",
  "downloads.duplicateSlug": "同じスラッグのダウンロードリソースが既に存在します",
  "downloads.invalidMirrorUrl":
    "すべてのミラー URL は有効な http:// または https:// URL である必要があります",
} as const;

type _AssertZhCn = AssertExactFlatKeys<typeof ERRORS_EN, typeof ERRORS_ZH_CN>;
type _AssertZhTw = AssertExactFlatKeys<typeof ERRORS_EN, typeof ERRORS_ZH_TW>;
type _AssertJa = AssertExactFlatKeys<typeof ERRORS_EN, typeof ERRORS_JA>;
export type _DownloadsErrorParity = [_AssertZhCn, _AssertZhTw, _AssertJa];

declare module "@openrin/i18n" {
  interface ServerErrorKeyRegistry extends Record<DownloadsServerErrorKey, true> {}
}

export const DOWNLOADS_SERVER_ERRORS: Record<
  SupportedLocale,
  Record<DownloadsServerErrorKey, string>
> = {
  en: ERRORS_EN,
  "zh-CN": ERRORS_ZH_CN,
  "zh-TW": ERRORS_ZH_TW,
  ja: ERRORS_JA,
};

let registered = false;

export function registerDownloadsServerErrors(): void {
  if (registered) return;
  registered = true;
  registerServerErrors("en", ERRORS_EN);
  registerServerErrors("zh-CN", ERRORS_ZH_CN);
  registerServerErrors("zh-TW", ERRORS_ZH_TW);
  registerServerErrors("ja", ERRORS_JA);
}
