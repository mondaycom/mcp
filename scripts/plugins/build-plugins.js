#!/usr/bin/env node
// Writes the skill copies that plugins ship.
//
// Skills are edited only in packages/agent-toolkit/skills/. A plugin that needs its own copy lists the skills it
// ships in its skills.json, and this script replaces its skills/ folder with copies of them. The copies are exact,
// unless skills.json sets a "prefix": then it goes in front of every skill name (Gemini requires "monday-").
// Plugins are the folders in plugins/, and .gemini-plugin. One without a skills.json (plugins/monday-crm) is left
// alone, and so is the ChatGPT plugin, whose zip takes the skills straight from the source (build-chatgpt-zip.js).
//
// Usage: node scripts/plugins/build-plugins.js            write the copies
//        node scripts/plugins/build-plugins.js --check    fail if a committed copy differs from what the build writes
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SOURCE = 'packages/agent-toolkit/skills';
const PLUGINS = 'plugins';
// Plugins whose host reads them from a folder at the root of the repo.
const ROOT_PLUGINS = ['.gemini-plugin'];
const PREFIX = /^[a-z0-9]+-$/;
const COMMAND = 'node scripts/plugins/build-plugins.js';
// macOS writes these into any folder it opens; they are git-ignored, so they never ship.
const IGNORED = new Set(['.DS_Store']);

/** A plugin's folder, relative to the repo root. */
function pluginDir(plugin) {
  return ROOT_PLUGINS.includes(plugin) ? plugin : `${PLUGINS}/${plugin}`;
}

/**
 * The plugin folders with committed skill copies: those with a skills.json, except Codex-only ones (ChatGPT).
 * A folder that also has a Claude manifest stays in, so adding a Codex manifest to it can't switch its checks off.
 */
function generatedPlugins(root) {
  const has = (name, file) => fs.existsSync(path.join(root, pluginDir(name), file));
  const inPlugins = fs
    .readdirSync(path.join(root, PLUGINS), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => !has(name, '.codex-plugin') || has(name, '.claude-plugin'));
  return [...ROOT_PLUGINS, ...inPlugins].filter((name) => has(name, 'skills.json')).sort();
}

/** Reads a plugin's skills.json, and rejects a bad prefix or a list with an unknown or repeated skill. */
function readSkillsConfig(root, plugin) {
  const file = `${pluginDir(plugin)}/skills.json`;
  const { skills, prefix = '' } = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  if (!Array.isArray(skills) || skills.length === 0) {
    throw new Error(`${file} must have a non-empty "skills" list`);
  }
  if (prefix !== '' && !PREFIX.test(prefix)) {
    throw new Error(`${file} has prefix '${prefix}'; it must be lowercase letters or digits and end with a hyphen`);
  }
  // Matching against the folder names also keeps paths like "../x" out.
  const available = fs.readdirSync(path.join(root, SOURCE));
  for (const skill of skills) {
    if (!available.includes(skill) || !fs.existsSync(path.join(root, SOURCE, skill, 'SKILL.md'))) {
      throw new Error(`${file} lists '${skill}', but there is no ${SOURCE}/${skill}/SKILL.md`);
    }
  }
  if (new Set(skills).size !== skills.length) {
    throw new Error(`${file} lists a skill twice`);
  }
  return { skills, prefix };
}

/** Puts `prefix` in front of every mention of the given skills, except inside paths and longer names. */
function prefixSkillNames(text, skills, prefix) {
  return text.replace(new RegExp(`(?<![A-Za-z0-9/-])(${skills.join('|')})(?![A-Za-z0-9-])`, 'g'), `${prefix}$1`);
}

/** Maps every file under `dir` to its content, keyed by its path relative to `dir`. */
function readTree(dir, rel = '', out = new Map()) {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED.has(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      readTree(full, entryRel, out);
    } else if (entry.isFile()) {
      out.set(entryRel, fs.readFileSync(full));
    } else {
      throw new Error(`${full} is not a regular file or folder`);
    }
  }
  return out;
}

/** The files a plugin's skills/ folder must hold. */
function expectedSkills(root, plugin) {
  const { skills, prefix } = readSkillsConfig(root, plugin);
  const files = new Map();
  for (const skill of skills) {
    readTree(path.join(root, SOURCE, skill), `${prefix}${skill}`, files);
  }
  if (prefix) {
    for (const [rel, content] of files) {
      if (rel.endsWith('.md')) {
        files.set(rel, Buffer.from(prefixSkillNames(content.toString('utf8'), skills, prefix)));
      }
    }
  }
  return files;
}

function buildPlugin(root, plugin) {
  const files = expectedSkills(root, plugin);
  const target = path.join(root, pluginDir(plugin), 'skills');
  fs.rmSync(target, { recursive: true, force: true });
  for (const [rel, content] of files) {
    const file = path.join(target, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return files.size;
}

/** Lists how a plugin's skills/ folder differs from what the build would write. */
function checkPlugin(root, plugin) {
  const expected = expectedSkills(root, plugin);
  const where = `${pluginDir(plugin)}/skills`;
  const actual = readTree(path.join(root, where));
  const errors = [];
  for (const [rel, content] of expected) {
    if (!actual.has(rel)) {
      errors.push(`${where}/${rel} is missing`);
    } else if (!actual.get(rel).equals(content)) {
      errors.push(`${where}/${rel} differs from what the build writes from ${SOURCE}`);
    }
  }
  for (const rel of actual.keys()) {
    if (!expected.has(rel)) {
      errors.push(`${where}/${rel} is not in any skill this plugin ships`);
    }
  }
  return errors.sort();
}

module.exports = { buildPlugin, checkPlugin, expectedSkills, generatedPlugins, pluginDir, readSkillsConfig, readTree };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--check')) {
    console.error(`usage: ${COMMAND} [--check]`);
    process.exit(2);
  }
  const root = path.resolve(__dirname, '..', '..');
  try {
    const plugins = generatedPlugins(root);
    if (args.includes('--check')) {
      const errors = plugins.flatMap((plugin) => checkPlugin(root, plugin));
      for (const e of errors) {
        console.error(`error  ${e}`);
      }
      if (errors.length > 0) {
        console.error(
          `\nPlugin skills are generated. Edit them in ${SOURCE}/, run \`${COMMAND}\` and commit the result.\n` +
            'A hand edit to a copy is overwritten by the next build.',
        );
        process.exit(1);
      }
      console.log(`${plugins.length} plugin(s) match ${SOURCE}.`);
    } else {
      for (const plugin of plugins) {
        console.log(`${pluginDir(plugin)}/skills: ${buildPlugin(root, plugin)} file(s) written`);
      }
    }
  } catch (e) {
    console.error(`error  ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
