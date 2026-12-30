# Plugins

| Folder | Plugin | Skills |
|---|---|---|
| `chatgpt` | `monday-com` for ChatGPT | Taken from `packages/agent-toolkit/skills/` when the zip is built |
| `claude-cowork` | `monday-com` for Claude | Generated from `packages/agent-toolkit/skills/` |
| `monday-crm` | `monday-crm` for Claude | Written in the plugin folder |

## Plugins with generated skills

This covers `claude-cowork`. Its `skills.json` lists the skills it ships, and its `skills/` folder holds copies of them. Don't edit those copies: the next build overwrites them, and CI fails when a copy differs from its source.

To change a skill:

1. Edit it in `packages/agent-toolkit/skills/`.
2. Run `node scripts/plugins/build-plugins.js`.
3. Raise the version in the plugin's `plugin.json` and in its entry in `.claude-plugin/marketplace.json`, and add a CHANGELOG entry. Claude updates installed plugins only when the version changes.
4. Commit the skill and the copies together.

## The ChatGPT plugin

ChatGPT gets the plugin as an uploaded zip, so its skills aren't committed in `plugins/chatgpt`. Its `skills.json` lists the skills the zip includes. Changing one of those skills needs no change here; the next zip picks it up.

To release a new version:

1. Raise the version in `plugins/chatgpt/.codex-plugin/plugin.json`, add a CHANGELOG entry, and merge.
2. Run the "ChatGPT plugin zip" workflow on `master`. It creates a `chatgpt-v<version>` GitHub release with the zip, and fails if that version was already released.
3. Upload the zip to OpenAI.

To build the zip locally, run `node scripts/plugins/build-chatgpt-zip.js <output-dir>`.
