import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import { Download } from "lucide-vue-next";
import { defineAsyncComponent } from "vue";
import { loadDownloadsAdminLocale } from "./i18n/admin-async.ts";
import { DOWNLOADS_PLUGIN_ID } from "./lib/types.ts";

const DownloadToolbarButton = defineAsyncComponent(
  () => import("./admin/DownloadToolbarButton.vue"),
);

const EAGER_MESSAGES: Readonly<Record<string, { nav: string; insertIntoEntry: string }>> = {
  en: { nav: "Download Panels", insertIntoEntry: "Insert download card" },
  "zh-CN": { nav: "资源下载面板", insertIntoEntry: "插入下载卡片" },
  "zh-TW": { nav: "資源下載面板", insertIntoEntry: "插入下載卡片" },
  ja: { nav: "ダウンロードパネル", insertIntoEntry: "ダウンロードカードを挿入" },
};

export const downloadsAdminPlugin = defineAdminPlugin({
  id: DOWNLOADS_PLUGIN_ID,
  inject: ["admin"],
  apply(ctx) {
    const admin = ctx.require("admin");
    for (const [locale, messages] of Object.entries(EAGER_MESSAGES)) {
      ctx.onDispose(admin.addMessages(locale, { downloads: messages }));
    }
    ctx.onDispose(
      admin.addSlot("editor:toolbar", {
        id: "downloads:insert",
        component: DownloadToolbarButton,
        order: 20,
      }),
    );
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
