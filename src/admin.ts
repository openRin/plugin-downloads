import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import { Download } from "lucide-vue-next";
import { loadDownloadsAdminLocale } from "./i18n/admin-async.ts";
import { DOWNLOADS_PLUGIN_ID } from "./lib/types.ts";

const NAV_LABELS: Readonly<Record<string, string>> = {
  en: "Download Panels",
  "zh-CN": "资源下载面板",
  "zh-TW": "資源下載面板",
  ja: "ダウンロードパネル",
};

export const downloadsAdminPlugin = defineAdminPlugin({
  id: DOWNLOADS_PLUGIN_ID,
  inject: ["admin"],
  apply(ctx) {
    const admin = ctx.require("admin");
    for (const [locale, label] of Object.entries(NAV_LABELS)) {
      ctx.onDispose(admin.addMessages(locale, { downloads: { nav: label } }));
    }
    ctx.onDispose(admin.addLocaleLoader(loadDownloadsAdminLocale));
    ctx.onDispose(
      admin.addRoute({
        path: "/downloads",
        name: "downloads",
        component: () => import("./admin/DownloadsPage.vue"),
        meta: {
          titleKey: "downloads.nav",
          permission: "site:manage",
          skeleton: "list",
          featureId: DOWNLOADS_PLUGIN_ID,
        },
      }),
    );
    ctx.onDispose(
      admin.addNavItem({
        id: "downloads",
        labelKey: "downloads.nav",
        to: "/downloads",
        icon: Download,
        section: "content",
        order: 45,
        permission: "site:manage",
        featureId: DOWNLOADS_PLUGIN_ID,
      }),
    );
  },
});

export default downloadsAdminPlugin;
