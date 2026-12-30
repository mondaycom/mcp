#!/usr/bin/env node
// Checks .gemini-plugin against the rules for manifests in Google's partner plugin guide.
//
// The rules for the skills themselves are in packages/agent-toolkit/scripts/validate-skills.js, which CI also runs on
// .gemini-plugin/skills. The version and CHANGELOG are checked by check-plugin-versions.js.
//
// Usage: node scripts/plugins/check-gemini-plugin.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { readSkillsConfig } = require('./build-plugins');

const PLUGIN = '.gemini-plugin';
// Google requires a README, a changelog and a license. The license is the repo's own.
const REQUIRED_FILES = [`${PLUGIN}/README.md`, `${PLUGIN}/CHANGELOG.md`, 'LICENSE'];
const REQUIRED = ['name', 'displayName', 'version', 'description', 'author', 'skills', 'mcpServers'];
// The published name. Google identifies the plugin by it, so it must not change.
const NAME = 'monday-work-management';

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

/** Returns the manifest's problems. Paths in the manifest are relative to the repo root. */
function checkGeminiPlugin(root) {
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
  const manifest = readJson(`${PLUGIN}/plugin.json`);
  const { skills, prefix } = readSkillsConfig(root, PLUGIN);

  const errors = REQUIRED.filter((key) => !manifest[key]).map((key) => `plugin.json: missing '${key}'`);
  for (const file of REQUIRED_FILES) {
    if (!fs.existsSync(path.join(root, file))) {
      errors.push(`${file} is missing`);
    }
  }
  if (manifest.name && manifest.name !== NAME) {
    errors.push(`plugin.json: name must stay '${NAME}'`);
  }
  if (prefix !== 'monday-') {
    errors.push("skills.json: prefix must be 'monday-'");
  }
  const expected = skills.map((skill) => `./${PLUGIN}/skills/${prefix}${skill}/SKILL.md`);
  if (JSON.stringify(manifest.skills) !== JSON.stringify(expected)) {
    errors.push(`plugin.json: 'skills' must be ${JSON.stringify(expected)}, to match skills.json`);
  }

  const author = parseUrl(manifest.author?.url);
  if (!author) {
    errors.push('plugin.json: author.url must be a URL');
  }
  if (!manifest.mcpServers) {
    return errors;
  }
  let servers;
  try {
    servers = Object.entries(readJson(manifest.mcpServers).mcpServers ?? {});
  } catch (e) {
    return [...errors, `${manifest.mcpServers}: ${e.message}`];
  }
  if (servers.length === 0) {
    errors.push(`${manifest.mcpServers}: lists no servers`);
  }
  const authorHost = author?.hostname.replace(/^www\./, '');
  for (const [id, server] of servers) {
    if (server.type !== 'http' || server.command) {
      errors.push(`${manifest.mcpServers}: ${id} must be a remote server with type 'http' and no command`);
    }
    const url = parseUrl(server.url);
    if (url?.protocol !== 'https:') {
      errors.push(`${manifest.mcpServers}: ${id} must use https`);
    } else if (authorHost && url.hostname !== authorHost && !url.hostname.endsWith(`.${authorHost}`)) {
      errors.push(`${manifest.mcpServers}: ${id}: ${url.hostname} is not under ${authorHost}, the author.url domain`);
    }
  }
  return errors;
}

module.exports = { checkGeminiPlugin };

if (require.main === module) {
  let errors;
  try {
    errors = checkGeminiPlugin(path.resolve(__dirname, '..', '..'));
  } catch (e) {
    errors = [e instanceof Error ? e.message : String(e)];
  }
  for (const e of errors) {
    console.error(`error  ${e}`);
  }
  if (errors.length === 0) {
    console.log('The Gemini plugin manifest is valid.');
  }
  process.exit(errors.length ? 1 : 0);
}
