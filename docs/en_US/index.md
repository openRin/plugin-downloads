# Download Panels

Present structured download cards below article prose or inside a standalone `/downloads` directory with multi-mirror links, automatic cloud-drive provider badges, per-mirror one-click extraction code copy, live download counters, zero-extra-RTT entry SSR, and full R2 Static Mirror compatibility.

- **Multi-Mirror, Per-Mirror Codes & Provider Badges**: Attach multiple strictly validated `http(s)` mirror links per resource with automatic brand badge detection for Direct, Baidu Pan, Aliyun Drive, 123Pan, Quark, Lanzou, CTFile, GitHub, Weiyun, Cloud189, 360 Yunpan, UC Drive, Wenshushu, Google Drive, OneDrive, and MEGA (with manual override). Each mirror supports its own optional extraction code while staying backward-compatible with legacy resource-level `extract_code`. When any mirror defines a code, every tile displays an aligned bottom bar (`Code` + `Copy` or `No code`).
- **Inline Prose Embeds (`[[download:<slug>]]`)**: Click the download icon in the article editor toolbar to search and insert an existing resource, or create a new resource on the spot and auto-insert its `[[download:<slug>]]` shortcode. Admin list rows also include a one-click shortcode copy button. Resources embedded inline are automatically deduplicated from the legacy `entry:after-prose` slot.
- **Default-Off Standalone Directory (`/downloads`)**: The standalone `/downloads` directory page and navigation entry are disabled by default (`showPublicPage: false`). When disabled, `/downloads` returns 404 and emits no mirror paths, while inline article embeds and download count APIs keep working. When enabled, directory cards display links to published related posts (resolved from both `entry_embeds` and legacy `entry_slug`).
- **Slot Ordering**: Legacy `entrySlug`-targeted resources not already embedded inline mount in `entry:after-prose` with `order: -20` so they appear above lower-priority notices (such as `plugin-entry-notice` at `order: 50`).
- **R2 Static Mirror Compatible**: Entry resources piggyback onto the entry page via `extendPageBatch("entry")` and `ssr.addProseEmbed("download")`. On mount, the zero-Vue vanilla TS island fetches `GET /api/v1/downloads/stats?ids=...` to hydrate live download counts. Click tracking uses `keepalive` / `sendBeacon` with `setCacheScope("none")` and `skipD1Bookmark()` so navigation is never blocked and static mirrors are never busted.
- **Admin UI & MCP Tools**: Manage resources with search, status filtering, pagination, a standalone directory toggle, and a dynamic mirror link editor (add/remove/reorder), plus 3 MCP tools (`list_downloads`, `upsert_download`, `delete_download`).

## Preview

![Download Panels /downloads catalog with version, size, license, copyable extract code, and mirrors](/screenshots/plugin-downloads-public.webp)

![Download Panels admin list with download counters, visibility toggles, and sorting](/screenshots/plugin-downloads-admin.webp)

## Installation & Usage

1. Add the repository to `RIN_PLUGINS` in your deployment environment:

```bash
RIN_PLUGINS="openRin/plugin-downloads#main"
```

2. Redeploy and run plugin migrations, then open **Admin -> Content -> Download Panels**:
   - Click **New Resource**, enter a title, and add at least one `http://` or `https://` mirror link; pasting known cloud-drive URLs auto-detects the provider badge and fills a blank label, and each mirror can carry its own extraction code;
   - Optionally fill in version, file size, license, and a short note (the legacy shared extraction code remains available under a collapsible fallback section);
   - In the article editor toolbar, click the download icon to insert an existing resource or create a new one and drop `[[download:<slug>]]` anywhere in the prose (you can also copy any resource's shortcode from the admin list);
   - To expose the standalone `/downloads` directory page and navigation link, click **Settings** in the admin toolbar and enable **Enable standalone /downloads directory page**; when enabled, cards show links to published related posts;
   - Control directory ordering with **Sort order** and visibility with **Active / Hidden** status.

<details>
<summary>Developer Reference (Manifest, API, MCP & Tables)</summary>

### Manifest Summary

| Field | Value |
| --- | --- |
| `id` | `downloads` |
| `version` | `1.0.0` |
| `defaultEnabled` | `true` |
| `islands` | `{ "downloads": "./src/island.ts" }` |
| `ownedTables` | `download_resources` |
| `serverCapabilities.routes` | `["/v1/admin/downloads", "/v1/downloads"]` |
| `serverCapabilities.publicReadRoutes` | `["/v1/downloads"]` |
| `serverCapabilities.services` | `["db", "router", "mcp"]` |

### HTTP API

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/v1/downloads` | Public | Paginated listing of `active` resources; supports `?entrySlug=`, `?q=`, `?page=`, `?pageSize=`. |
| `GET /api/v1/downloads/stats?ids=...` | Public | Live download counts for requested IDs (`Cache-Control: no-store`). |
| `GET /api/v1/downloads/:id` | Public | Single active resource detail (`Cache-Control: no-store`). |
| `POST /api/v1/downloads/:id/hit` | Public (rate-limited) | Atomically increments `download_count` for active resources; sets `setCacheScope("none")` and `skipD1Bookmark()` (`Cache-Control: no-store`). |
| `GET /api/v1/admin/downloads` | `site:manage` | Paginated admin resource listing (supports `?status=` and `?q=`). |
| `GET /api/v1/admin/downloads/settings` | `site:manage` | Read download panel settings (`showPublicPage`, defaults to `false`). |
| `PUT /api/v1/admin/downloads/settings` | `site:manage` | Update download panel settings; sets `setCacheScope("full")`. |
| `GET /api/v1/admin/downloads/:id` | `site:manage` | Full detail for a single resource. |
| `POST /api/v1/admin/downloads` | `site:manage` | Create a download resource; sets `setCacheScope("plugin:downloads\|embed:download:<slug>")`. |
| `PUT /api/v1/admin/downloads/:id` | `site:manage` | Update a download resource; sets `plugin:downloads\|embed:download:<slug>` (or `plugin:downloads\|embed:download` if slug changed). |
| `POST /api/v1/admin/downloads/:id/toggle-status` | `site:manage` | Toggle status between `active` and `hidden`; sets `setCacheScope("plugin:downloads\|embed:download:<slug>")`. |
| `DELETE /api/v1/admin/downloads/:id` | `site:manage` | Delete a download resource; sets `setCacheScope("plugin:downloads\|embed:download:<slug>")`. |

### MCP Tools

| Tool | Mutating | Description |
| --- | --- | --- |
| `list_downloads` | No | Paginated listing of download resources and counts. |
| `upsert_download` | Yes | Create or update a resource by `id` or `slug` (validates `http(s)` mirror URLs; accepts optional `extractCode` and `provider`). |
| `delete_download` | Yes | Delete a download resource by ID. |

### Database Tables

- `download_resources`: `id`, `slug` (`UNIQUE`), `entry_slug`, `title`, `version`, `file_size`, `license`, `extract_code` (legacy shared fallback), `note`, `mirrors_json` (`label`, `url`, optional `extractCode`, `provider`), `download_count`, `status` (`active` / `hidden`), `sort_order`, `created_at`, `updated_at`.

</details>
