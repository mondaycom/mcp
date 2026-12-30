# Changelog

All notable changes to the `monday-com` Claude plugin are documented here.

## [0.3.2] — 2026-12-30

### Changed
- `onboard-to-monday` lists the user's existing boards with `workspace_info` instead of `search`, which needs a board name and could time out on an empty search term.

## [0.3.1] — 2026-12-29

### Changed
- `board-setup` deletes a board's `topics` group only when it is still titled "Group Title" and has no items. In every other case the group is kept; if it is still titled "Group Title" and has items, it is renamed, normally to the first stage. The skill's tool list moved to `references/tools.md`.

## [0.3.0] — 2026-12-27

### Changed
- All six skills updated to the current monday MCP tools.
- `onboard-to-monday` can preview the board before building it, and can add a dashboard.
- Skill descriptions say which skill to use when a request could match more than one.
- The plugin's source moved to `mondaycom/mcp`, under `plugins/claude-cowork`. The plugin name and connector are unchanged.
