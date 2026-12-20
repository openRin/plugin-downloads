# @openrin/plugin-downloads

Official standalone download panels plugin (`manifestVersion: 2`, id `downloads`) for OpenRin apps.

- Structured download resource cards embedded in `entry:after-prose` targeting posts by `entrySlug`, plus a standalone `/downloads` and `/downloads/page/:page` directory with `mirrorPaths`
- Multiple validated `http(s)` mirror links per resource (e.g. Direct, GitHub, Cloud Drive), optional version, file size, license, short note, and one-click extraction code copy
- Zero-Vue vanilla TS island (`downloads:downloads`) that live-hydrates download counts and tracks clicks without blocking navigation under R2 Static Mirror
- Admin `list-card` management UI with search, pagination, visibility toggle, and dynamic mirror link editor (add/remove/reorder)
- 3 MCP tools (`list_downloads`, `upsert_download`, `delete_download`) and 4-locale i18n (`en`, `zh-CN`, `zh-TW`, `ja`)

## Documentation

- [中文文档](./docs/zh_CN/index.md)
- [English Documentation](./docs/en_US/index.md)

## Development

```bash
bun install
bun run check
bun test
```

## License

MIT
