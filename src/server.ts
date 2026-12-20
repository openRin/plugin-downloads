import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import { registerDownloadsServerErrors } from "./i18n/errors.ts";
import { DOWNLOADS_PLUGIN_ID } from "./lib/types.ts";
import { DOWNLOADS_MIGRATIONS, DOWNLOADS_OWNED_TABLES } from "./migrations.ts";
import { DOWNLOADS_MCP_TOOLS } from "./server/mcp-tools.ts";
import { createDownloadsAdminRoutes } from "./server/routes-admin.ts";
import { createDownloadsPublicRoutes } from "./server/routes-public.ts";

registerDownloadsServerErrors();

export { DOWNLOADS_MIGRATIONS };

export const downloadsServerPlugin = defineServerPlugin({
  id: DOWNLOADS_PLUGIN_ID,
  name: "Download Panels",
  version: "1.0.0",
  description:
    "Structured download panels with multi-mirror links, extraction code copy, live counters, and /downloads directory",
  defaultEnabled: true,
  inject: { required: ["db", "router"], optional: ["mcp"] },
  migrations: DOWNLOADS_MIGRATIONS,
  ownedTables: DOWNLOADS_OWNED_TABLES,
  apply(ctx) {
    registerDownloadsServerErrors();
    const dbService = ctx.require("db");
    const router = ctx.require("router");

    const mcpService = typeof ctx.service === "function" ? ctx.service("mcp") : undefined;
    if (mcpService) {
      for (const tool of DOWNLOADS_MCP_TOOLS) {
        ctx.onDispose(mcpService.registerTool(tool));
      }
    } else if (typeof ctx.inject === "function") {
      ctx.inject(["mcp"], (mCtx) => {
        const mcp = mCtx.require("mcp");
        for (const tool of DOWNLOADS_MCP_TOOLS) {
          mCtx.onDispose(mcp.registerTool(tool));
        }
      });
    }

    ctx.onDispose(
      router.route("/v1/admin/downloads", createDownloadsAdminRoutes(() => dbService.raw) as never),
    );
    ctx.onDispose(
      router.route("/v1/downloads", createDownloadsPublicRoutes(() => dbService.raw) as never),
    );
  },
});

export default downloadsServerPlugin;
