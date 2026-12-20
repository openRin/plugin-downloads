import type { TranslationSections } from "@openrin/i18n/async";
import type {} from "./index.ts";

export async function loadDownloadsAdminLocale(locale: string): Promise<TranslationSections> {
  switch (locale) {
    case "zh-TW":
      return (await import("./dictionaries/zh-TW.ts")).downloadsAdmin;
    case "en":
      return (await import("./dictionaries/en.ts")).downloadsAdmin;
    case "ja":
      return (await import("./dictionaries/ja.ts")).downloadsAdmin;
    default:
      return (await import("./dictionaries/zh-CN.ts")).downloadsAdmin;
  }
}
