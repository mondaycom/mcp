#!/usr/bin/env node
// Fails when a plugin with generated skills changed without a new version. Claude decides whether to update an
// installed plugin from its version, so a change without a bump reaches nobody who already has the plugin.
//
// The version is in the plugin's plugin.json and in its marketplace entry, and both must match. The Gemini plugin
// has no marketplace entry, so only its plugin.json counts.
//
// Also fails when the marketplace lists a plugin that isn't in the repo, or when a plugin's skills.json was removed,
// which would turn these checks off for it.
//
// Usage: node scripts/plugins/check-plugin-versions.js <base-ref>    (e.g. origin/master)
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { generatedPlugins, pluginDir } = require('./build-plugins');

const GEMINI = '.gemini-plugin';
const VERSION = /^\d+\.\d+\.\d+$/;

function compareVersions(a, b) {
  const [pa, pb] = [a, b].map((v) => v.split('.').map(Number));
  return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2];
}

/** The path of a generated plugin's manifest. */
function manifestPathOf(plugin) {
  return plugin === GEMINI ? `${GEMINI}/plugin.json` : `${pluginDir(plugin)}/.claude-plugin/plugin.json`;
}

/** Whether a changelog has a heading for a version, such as `## [1.2.3]`. */
function changelogHas(changelog, version) {
  return changelog.split('\n').some((line) => /^## \[?([^\]\s]+)\]?/.exec(line)?.[1] === version);
}

/**
 * Returns the problems with one plugin. `marketplaceEntry` is undefined when the marketplace doesn't list it, and
 * null when the plugin has no marketplace. `baseVersion` is undefined when the plugin is new.
 */
function checkPluginVersion({ plugin, manifest, marketplaceEntry, baseVersion, changed, changelog }) {
  const errors = [];
  const { name, version } = manifest;
  if (!VERSION.test(version)) {
    return [`${plugin}: version '${version}' in plugin.json must be MAJOR.MINOR.PATCH`];
  }
  if (marketplaceEntry === undefined) {
    errors.push(`${plugin}: .claude-plugin/marketplace.json has no entry with source ./plugins/${plugin}`);
  } else if (marketplaceEntry !== null) {
    if (marketplaceEntry.name !== name) {
      errors.push(`${plugin}: named '${name}' in plugin.json but '${marketplaceEntry.name}' in the marketplace`);
    }
    if (marketplaceEntry.version !== version) {
      errors.push(`${plugin}: version ${version} in plugin.json but ${marketplaceEntry.version} in the marketplace`);
    }
  }
  if (baseVersion !== undefined && !VERSION.test(baseVersion)) {
    errors.push(`${plugin}: can't compare ${version} with the base version '${baseVersion}'`);
  } else if (changed && baseVersion !== undefined && compareVersions(version, baseVersion) <= 0) {
    errors.push(
      `${plugin}: files changed but the version went from ${baseVersion} to ${version}; raise it in plugin.json${marketplaceEntry === null ? '' : ' and the marketplace entry'}`,
    );
  }
  if (!changelogHas(changelog, version)) {
    errors.push(`${plugin}: CHANGELOG.md has no '## [${version}]' entry`);
  }
  return errors;
}

function checkRepo(root, base) {
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  // Compare with where the branch left the base, so a release on the base since then isn't blamed on this change.
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const marketplace = JSON.parse(read('.claude-plugin/marketplace.json'));

  const exists = (rel) => fs.existsSync(path.join(root, rel));
  const errors = [];
  for (const { name, source } of marketplace.plugins) {
    if (typeof source === 'string' && !exists(`${source}/.claude-plugin/plugin.json`)) {
      errors.push(`.claude-plugin/marketplace.json lists '${name}', but ${source} has no .claude-plugin/plugin.json`);
    }
  }
  const baseFiles = git('ls-tree', '-r', '--name-only', mergeBase, '--', 'plugins', GEMINI).split('\n');
  for (const file of baseFiles.filter((f) => /^(plugins\/[^/]+|\.gemini-plugin)\/skills\.json$/.test(f))) {
    if (!exists(file) && exists(manifestPathOf(path.basename(path.dirname(file))))) {
      errors.push(`${file} was removed, so nothing would check that plugin's skills and version`);
    }
  }

  const versionErrors = generatedPlugins(root).flatMap((plugin) => {
    const dir = pluginDir(plugin);
    const manifestPath = manifestPathOf(plugin);
    const isNew = !baseFiles.includes(manifestPath);
    return checkPluginVersion({
      plugin,
      manifest: JSON.parse(read(manifestPath)),
      marketplaceEntry: plugin === GEMINI ? null : marketplace.plugins.find((entry) => entry.source === `./${dir}`),
      baseVersion: isNew ? undefined : JSON.parse(git('show', `${mergeBase}:${manifestPath}`)).version,
      changed: git('diff', '--name-only', mergeBase, '--', dir).trim() !== '',
      changelog: exists(`${dir}/CHANGELOG.md`) ? read(`${dir}/CHANGELOG.md`) : '',
    });
  });
  return [...errors, ...versionErrors];
}

module.exports = { VERSION, changelogHas, checkPluginVersion, checkRepo };

if (require.main === module) {
  const base = process.argv[2];
  if (!base) {
    console.error('usage: node scripts/plugins/check-plugin-versions.js <base-ref>');
    process.exit(2);
  }
  let errors;
  try {
    errors = checkRepo(path.resolve(__dirname, '..', '..'), base);
  } catch (e) {
    errors = [e instanceof Error ? e.message : String(e)];
  }
  for (const e of errors) {
    console.error(`error  ${e}`);
  }
  if (errors.length === 0) {
    console.log('Plugin versions are consistent.');
  }
  process.exit(errors.length ? 1 : 0);
}
