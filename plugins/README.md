# Plugins

| Folder | Plugin | Skills |
|---|---|---|
| `chatgpt` | `monday-com` for ChatGPT | Taken from `packages/agent-toolkit/skills/` when the zip is built |
| `claude-cowork` | `monday-com` for Claude | Generated from `packages/agent-toolkit/skills/` |
| `monday-crm` | `monday-crm` for Claude | Written in the plugin folder |

The Gemini plugin, `monday-work-management`, is in `.gemini-plugin` at the root of the repo.

## Plugins with generated skills

This covers `claude-cowork` and `.gemini-plugin`. A plugin's `skills.json` lists the skills it ships, and its `skills/` folder holds copies of them. Don't edit those copies: the next build overwrites them, and CI fails when a copy differs from what the build writes.

To change a skill:

1. Edit it in `packages/agent-toolkit/skills/`.
2. Run `node scripts/plugins/build-plugins.js`.
3. For each plugin whose copies changed, raise the version in its `plugin.json` and add a CHANGELOG entry. For Claude, raise it in `.claude-plugin/marketplace.json` too: Claude updates installed plugins only when the version changes.
4. Commit the skill and the copies together.

## The Gemini plugin

Google requires skill names to start with the partner's brand, so `skills.json` sets `"prefix": "monday-"`. The build puts it on each skill's folder and name, and wherever one of the plugin's skills mentions another. When you add or remove a skill, also update the `skills` list in `.gemini-plugin/plugin.json`. `node scripts/plugins/check-gemini-plugin.js` checks the manifest against Google's rules.

To release a new version:

1. Raise the version in `.gemini-plugin/plugin.json`, add a CHANGELOG entry, and merge.
2. Tag the merge commit on `master` as `gemini-v<version>`. A plain `v<version>` tag would be confused with the package releases.

How Google picks up a new version from this repo is still to be confirmed.

## The ChatGPT plugin

ChatGPT gets the plugin as an uploaded zip, so its skills aren't committed in `plugins/chatgpt`. Its `skills.json` lists the skills the zip includes. Changing one of those skills needs no change here; the next zip picks it up.

To release a new version:

1. Raise the version in `plugins/chatgpt/.codex-plugin/plugin.json`, add a CHANGELOG entry, and merge.
2. Run the "ChatGPT plugin zip" workflow on `master`. It creates a `chatgpt-v<version>` GitHub release with the zip, and fails if that version was already released.
3. Upload the zip to OpenAI.

To build the zip locally, run `node scripts/plugins/build-chatgpt-zip.js <output-dir>`.
