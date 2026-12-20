# Download Panels

Present structured download cards below article prose or inside a standalone `/downloads` directory with multi-mirror links, automatic cloud-drive provider badges, per-mirror one-click extraction code copy, live download counters, zero-extra-RTT entry SSR, and full R2 Static Mirror compatibility.

- **Multi-Mirror, Per-Mirror Codes & Provider Badges**: Attach multiple strictly validated `http(s)` mirror links per resource with automatic brand badge detection for Direct, Baidu Pan, Aliyun Drive, 123Pan, Quark, Lanzou, CTFile, GitHub, Weiyun, Cloud189, 360 Yunpan, UC Drive, Wenshushu, Google Drive, OneDrive, and MEGA (with manual override). Each mirror supports its own optional extraction code while staying backward-compatible with legacy resource-level `extract_code`. When any mirror defines a code, every tile displays an aligned bottom bar (`Code` + `Copy` or `No code`).
- **Slot Ordering**: Mounted in `entry:after-prose` with `order: -20` so download panels appear above lower-priority notices (such as `plugin-entry-notice` at `order: 50`).
- **R2 Static Mirror Compatible**: Entry-targeted resources piggyback onto the entry page's D1 `batch` via `extendPageBatch("entry")`. On mount, the zero-Vue vanilla TS island fetches `GET /api/v1/downloads/stats?ids=...` to hydrate live download counts. Click tracking uses `keepalive` / `sendBeacon` with `setCacheScope("none")` and `skipD1Bookmark()` so navigation is never blocked and static mirrors are never busted.
- **Embedded & Directory Views**: Bind a resource to a post via `entrySlug` to mount it in `entry:after-prose`, or browse all active resources on the paginated `/downloads` and `/downloads/page/:page` directory (mirrored up to 20 pages across locales).
- **Admin UI & MCP Tools**: Manage resources with search, status filtering, pagination, and a dynamic mirror link editor (add/remove/reorder), plus 3 MCP tools (`list_downloads`, `upsert_download`, `delete_download`).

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
   - Optionally set **Target Post Slug** to embed the card after that post's prose;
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
| `GET /api/v1/admin/downloads/:id` | `site:manage` | Full detail for a single resource. |
| `POST /api/v1/admin/downloads` | `site:manage` | Create a download resource; sets `setCacheScope("plugin:downloads")`. |
| `PUT /api/v1/admin/downloads/:id` | `site:manage` | Update a download resource; sets `setCacheScope("plugin:downloads")`. |
| `POST /api/v1/admin/downloads/:id/toggle-status` | `site:manage` | Toggle status between `active` and `hidden`; sets `setCacheScope("plugin:downloads")`. |
| `DELETE /api/v1/admin/downloads/:id` | `site:manage` | Delete a download resource; sets `setCacheScope("plugin:downloads")`. |

### MCP Tools

| Tool | Mutating | Description |
| --- | --- | --- |
| `list_downloads` | No | Paginated listing of download resources and counts. |
| `upsert_download` | Yes | Create or update a resource by `id` or `slug` (validates `http(s)` mirror URLs; accepts optional `extractCode` and `provider`). |
| `delete_download` | Yes | Delete a download resource by ID. |

### Database Tables

- `download_resources`: `id`, `slug` (`UNIQUE`), `entry_slug`, `title`, `version`, `file_size`, `license`, `extract_code` (legacy shared fallback), `note`, `mirrors_json` (`label`, `url`, optional `extractCode`, `provider`), `download_count`, `status` (`active` / `hidden`), `sort_order`, `created_at`, `updated_at`.

</details>
