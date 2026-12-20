# AGENTS.md — `@openrin/plugin-downloads`

Official standalone download panels plugin (`rin.plugin.json`, `manifestVersion: 2`, id `downloads`) for OpenRin apps: zero-extra-RTT `entry:after-prose` download resource cards targeting `entrySlug`, standalone `/downloads` + `/downloads/page/:page` directory with `mirrorPaths` (up to 20 pages), zero-Vue vanilla TS island (`downloads:downloads`) with live count hydration, extraction code copy, and non-blocking hit tracking, Admin `list-card` management UI with dynamic mirror editor, 3 MCP tools, and 4-locale i18n.

## Commands

- `bun run check` (`tsc --noEmit`)
- `bun test`

## Boundaries

- Keep non-test source files `<300` lines; strict TypeScript, zero `any`, no `.mjs`, no Node-only imports in `src/`.
- Vue 3 (`<script setup lang="ts">`) + `@openrin/ui` `Rin*` primitives + `@openrin/admin-ui` (`AdminListState`, `AdminPagination`) + `lucide-vue-next` (`:size="N"`, no hand-written `<svg>`). Island (`src/island.ts`) is zero-Vue vanilla TS with zero `innerHTML` / `outerHTML` / `insertAdjacentHTML`.
- Pure `.less` consuming `var(--rin-*)` directly — never `@import "@openrin/ui/styles/*.less"`, never Tailwind, never decorative left borders.
- Use `<RinBadge>` built-in dot only with valid tones (`default`, `accent`, `muted`, `success`, `warning`, `danger`).
- Strictly validate all mirror URLs as `^https?://` on both backend and SSR rendering.
- Always call `setCacheScope(c, "none")` + `skipD1Bookmark(c)` on `POST /v1/downloads/:id/hit`.
- Always call `setCacheScope(c, "plugin:downloads")` on Admin and MCP mutations.
- Keep `docs/zh_CN/index.md` (`# 资源下载面板`) and `docs/en_US/index.md` (`# Download Panels`) synced whenever features, routes, or MCP tools change.
