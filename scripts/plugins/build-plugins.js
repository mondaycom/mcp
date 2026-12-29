#!/usr/bin/env node
// Writes the skill copies that plugins ship.
//
// Skills are edited only in packages/agent-toolkit/skills/. A plugin that needs its own copy lists the skills it
// ships in plugins/<plugin>/skills.json, and this script replaces plugins/<plugin>/skills/ with exact copies of
// them. A plugin folder without a skills.json (plugins/monday-crm) is left alone, and so is the ChatGPT plugin, whose
// zip takes the skills straight from the source (build-chatgpt-zip.js).
//
// Usage: node scripts/plugins/build-plugins.js            write the copies
//        node scripts/plugins/build-plugins.js --check    fail if a committed copy differs from its source
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SOURCE = 'packages/agent-toolkit/skills';
const PLUGINS = 'plugins';
const COMMAND = 'node scripts/plugins/build-plugins.js';
// macOS writes these into any folder it opens; they are git-ignored, so they never ship.
const IGNORED = new Set(['.DS_Store']);

/**
 * The plugin folders with committed skill copies: those with a skills.json, except Codex-only ones (ChatGPT).
 * A folder that also has a Claude manifest stays in, so adding a Codex manifest to it can't switch its checks off.
 */
function generatedPlugins(root) {
  const has = (name, file) => fs.existsSync(path.join(root, PLUGINS, name, file));
  return fs
    .readdirSync(path.join(root, PLUGINS), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => has(name, 'skills.json'))
    .filter((name) => !has(name, '.codex-plugin') || has(name, '.claude-plugin'))
    .sort();
}

/** Reads a plugin's skills.json, and rejects a list that names an unknown skill or the same one twice. */
function readSkillList(root, plugin) {
  const file = `${PLUGINS}/${plugin}/skills.json`;
  const { skills } = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  if (!Array.isArray(skills) || skills.length === 0) {
    throw new Error(`${file} must have a non-empty "skills" list`);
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
  return skills;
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
  const files = new Map();
  for (const skill of readSkillList(root, plugin)) {
    readTree(path.join(root, SOURCE, skill), skill, files);
  }
  return files;
}

function buildPlugin(root, plugin) {
  const files = expectedSkills(root, plugin);
  const target = path.join(root, PLUGINS, plugin, 'skills');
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
  const actual = readTree(path.join(root, PLUGINS, plugin, 'skills'));
  const where = `${PLUGINS}/${plugin}/skills`;
  const errors = [];
  for (const [rel, content] of expected) {
    if (!actual.has(rel)) {
      errors.push(`${where}/${rel} is missing`);
    } else if (!actual.get(rel).equals(content)) {
      errors.push(`${where}/${rel} differs from ${SOURCE}/${rel}`);
    }
  }
  for (const rel of actual.keys()) {
    if (!expected.has(rel)) {
      errors.push(`${where}/${rel} is not in any skill this plugin ships`);
    }
  }
  return errors.sort();
}

module.exports = { buildPlugin, checkPlugin, expectedSkills, generatedPlugins, readTree };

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
        console.log(`${PLUGINS}/${plugin}/skills: ${buildPlugin(root, plugin)} file(s) written`);
      }
    }
  } catch (e) {
    console.error(`error  ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
