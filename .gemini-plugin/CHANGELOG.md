# Changelog

All notable changes to this plugin are documented here. Versions follow [Semantic Versioning](https://semver.org).

## 1.1.0

- All six skills updated to the current monday.com MCP tools.
- `monday-onboard-to-monday` can show an interactive preview of the board before building it, add a dashboard, and invite teammates by email.
- `monday-onboard-to-monday` offers a new board to people who already use monday.com, instead of stopping.
- `monday-board-setup` can show a preview of the board before building it.
- `monday-board-setup` deletes a new board's default group only when it still has its default title and no items. It used to delete it every time.
- `monday-forms-builder` covers redirects, welcome and thank-you screens and drafts, and can find a form from its board. It no longer sets form passwords.
- The plugin's source moved to `mondaycom/mcp`, under `.gemini-plugin`. The plugin name and MCP server are unchanged.

## 1.0.2

- Skills synced from `mondaycom/skills` with live-verified tool behavior: region-safe form links,
  partial form header updates, confirmed column formats (color_picker is not writable), and no upload or
  invite offers when the tools are not listed.

## 1.0.1

- Skills synced from `mondaycom/skills` with every tool call matched to the current monday.com MCP tool schemas
  (parameter names, required fields and return values).
- MCP UI widgets are used only when the client lists them; otherwise skills answer in markdown with the board link.

## 1.0.0

- First release for Gemini Agent: the monday.com MCP server (`https://mcp.monday.com/mcp`) and six skills,
  `monday-onboard-to-monday`, `monday-board-setup`, `monday-task-management`, `monday-project-status-report`,
  `monday-docs-collaborator` and `monday-forms-builder`.
