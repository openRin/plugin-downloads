# 资源下载面板

在文章正文末尾或独立的 `/downloads` 资源目录页中展示结构化下载卡片，支持多镜像链接与网盘图标自动识别、按镜像独立提取码一键复制、实时下载计数、零额外 D1 RTT 的文章页合并查询以及 R2 静态镜像兼容。

- **多镜像、独立提取码与网盘识别**：单个资源支持配置多个严格校验的 `http(s)` 镜像链接，自动识别本地直链、百度云盘、阿里云盘、123盘、夸克网盘、蓝奏云、城通网盘、GitHub、腾讯微云、天翼云盘、360网盘、UC网盘、文叔叔、Google Drive、OneDrive、MEGA 等主流网盘并渲染品牌徽章（也可手动指定）；每个镜像支持单独设置提取码（并兼容旧版资源级共享 `extract_code` 回退），任意镜像配置提取码时全部卡片等高对齐展示。
- **正文内联嵌入（`[[download:<slug>]]`）**：支持在文章编辑器工具栏点击下载图标，搜索并插入已有资源，或当场新建资源后自动插入 `[[download:<slug>]]` 短代码；后台列表也提供一键复制短代码按钮。若某资源已在正文中内联嵌入，旧版 `entry:after-prose` 末尾挂载会自动去重，避免重复渲染。
- **默认关闭的独立目录页（`/downloads`）**：独立 `/downloads` 页面与导航入口默认关闭（`showPublicPage: false`），避免不需要聚合目录的站点出现多余入口；关闭时 `/downloads` 返回 404 且不生成静态镜像，但正文内联卡片与下载统计 API 仍正常工作。开启后，`/downloads` 卡片底部会自动显示引用该资源的已发布文章链接（同时兼容 `entry_embeds` 与旧版 `entry_slug`）。
- **槽位顺序**：未内联嵌入但仍绑定 `entrySlug` 的历史资源通过 `entry:after-prose`（`order: -20`）挂载，默认位于文章内容声明（如 `plugin-entry-notice`，`order: 50`）上方。
- **R2 静态镜像兼容**：文章页关联资源通过 `extendPageBatch("entry")` 与 `ssr.addProseEmbed("download")` 随 HTML 一并渲染；零 Vue 原生 TS Island 挂载后自动调用 `GET /api/v1/downloads/stats?ids=...` 回填最新下载次数。点击下载时以 `keepalive` / `sendBeacon` 异步上报计数，接口设置 `setCacheScope("none")` 与 `skipD1Bookmark()`，既不阻塞跳转也不破坏静态缓存。
- **管理后台与 MCP**：提供支持搜索、状态筛选、分页、独立目录页开关与动态镜像增删排序的管理界面，并注册 `list_downloads`、`upsert_download`、`delete_download` 三个 MCP 工具。

## 界面预览

![资源下载 /downloads 目录页，展示版本、体积、协议、提取码复制与多镜像按钮](/screenshots/plugin-downloads-public.webp)

![资源下载面板管理后台列表，支持下载统计与排序管理](/screenshots/plugin-downloads-admin.webp)

## 安装与使用

1. 在站点部署环境变量 `RIN_PLUGINS` 中添加本仓库：

```bash
RIN_PLUGINS="openRin/plugin-downloads#main"
```

2. 重新部署并执行插件数据库迁移后，前往管理后台 **内容管理** → **资源下载面板**：
   - 点击 **新建资源**，填写资源标题并添加至少一个 `http://` 或 `https://` 下载镜像；粘贴主流网盘链接时自动识别图标并填充空白名称，也可为每个镜像单独设置提取码；
   - 可选填写版本号、文件大小、协议与简短说明（旧版资源级共享提取码已折叠至兼容选项中）；
   - 在文章编辑器工具栏点击下载图标，选择已有资源或直接新建并插入 `[[download:<slug>]]` 到正文任意位置（也可在后台列表点击短代码一键复制）；
   - 如需对外展示独立 `/downloads` 资源目录页，点击后台右上角 **设置** 并勾选 **开启独立 /downloads 下载目录页**；开启后目录页卡片会展示关联的已发布文章链接；
   - 通过 **排序值** 与 **显示 / 隐藏** 状态控制目录展示顺序与可见性。

<details>
<summary>开发者参考（Manifest、API、MCP 与数据表）</summary>

### 清单声明

| 字段 | 值 |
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

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/v1/downloads` | 公开 | 分页返回启用状态（`active`）的资源列表，支持 `?entrySlug=`、`?q=`、`?page=`、`?pageSize=`。 |
| `GET /api/v1/downloads/stats?ids=...` | 公开 | 批量返回指定资源 ID 的最新下载次数（`Cache-Control: no-store`）。 |
| `GET /api/v1/downloads/:id` | 公开 | 返回单个启用资源的详情（`Cache-Control: no-store`）。 |
| `POST /api/v1/downloads/:id/hit` | 公开（限流） | 原子递增下载计数，设置 `setCacheScope("none")` 与 `skipD1Bookmark()`（`Cache-Control: no-store`）。 |
| `GET /api/v1/admin/downloads` | `site:manage` | 分页返回后台资源列表（支持 `?status=` 与 `?q=`）。 |
| `GET /api/v1/admin/downloads/settings` | `site:manage` | 读取下载面板设置（`showPublicPage`，默认 `false`）。 |
| `PUT /api/v1/admin/downloads/settings` | `site:manage` | 更新下载面板设置，设置 `setCacheScope("full")`。 |
| `GET /api/v1/admin/downloads/:id` | `site:manage` | 返回单个资源完整配置。 |
| `POST /api/v1/admin/downloads` | `site:manage` | 创建下载资源，设置 `setCacheScope("plugin:downloads\|embed:download:<slug>")`。 |
| `PUT /api/v1/admin/downloads/:id` | `site:manage` | 更新下载资源，设置 `plugin:downloads\|embed:download:<slug>`（修改 slug 时为 `plugin:downloads\|embed:download`）。 |
| `POST /api/v1/admin/downloads/:id/toggle-status` | `site:manage` | 切换资源显示 / 隐藏状态，设置 `setCacheScope("plugin:downloads\|embed:download:<slug>")`。 |
| `DELETE /api/v1/admin/downloads/:id` | `site:manage` | 删除下载资源，设置 `setCacheScope("plugin:downloads\|embed:download:<slug>")`。 |

### MCP 工具

| 工具名称 | 是否写入 | 说明 |
| --- | --- | --- |
| `list_downloads` | 否 | 分页列出下载资源与统计信息。 |
| `upsert_download` | 是 | 按 `id` 或 `slug` 创建或更新下载资源（镜像 URL 校验为 `http(s)`，支持可选 `extractCode` 与 `provider`）。 |
| `delete_download` | 是 | 删除指定 ID 的下载资源。 |

### 数据表结构

- `download_resources`：`id`、`slug`（唯一）、`entry_slug`、`title`、`version`、`file_size`、`license`、`extract_code`（旧版共享回退）、`note`、`mirrors_json`（包含 `label`、`url` 及可选 `extractCode`、`provider`）、`download_count`、`status`（`active` / `hidden`）、`sort_order`、`created_at`、`updated_at`。

</details>
