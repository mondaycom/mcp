# Plugins

| Folder | Plugin | Skills |
|---|---|---|
| `claude-cowork` | `monday-com` for Claude | Generated from `packages/agent-toolkit/skills/` |
| `monday-crm` | `monday-crm` for Claude | Written in the plugin folder |

## Plugins with generated skills

A plugin with a `skills.json` ships copies of the skills it lists. Don't edit the files in its `skills/` folder: the next build overwrites them, and CI fails when a copy differs from its source.

To change a skill:

1. Edit it in `packages/agent-toolkit/skills/`.
2. Run `node scripts/plugins/build-plugins.js`.
3. Raise the version in the plugin's `plugin.json` and in its entry in `.claude-plugin/marketplace.json`, and add a CHANGELOG entry. Claude updates installed plugins only when the version changes.
4. Commit the skill and the copies together.
