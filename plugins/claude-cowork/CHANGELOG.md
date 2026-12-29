# Changelog

All notable changes to the `monday-com` Claude plugin are documented here.

## [0.3.1] — 2026-12-29

### Changed
- `board-setup` checks that a new board's default group has no items before deleting it. If it has items, the group is kept and renamed.

## [0.3.0] — 2026-12-27

### Changed
- All six skills updated to the current monday MCP tools.
- `onboard-to-monday` can preview the board before building it, and can add a dashboard.
- Skill descriptions say which skill to use when a request could match more than one.
- The plugin's source moved to `mondaycom/mcp`, under `plugins/claude-cowork`. The plugin name and connector are unchanged.
