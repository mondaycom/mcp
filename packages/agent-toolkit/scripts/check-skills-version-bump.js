#!/usr/bin/env node
// Fails when a change under packages/agent-toolkit/skills/ comes without a new agent-toolkit version and a
// CHANGELOG entry for it. Every merge that touches packages/agent-toolkit publishes it (npm_publish.yml), so
// an unbumped version fails to publish, and an unpublished skill change never reaches the MCP server.
//
// Usage: node scripts/check-skills-version-bump.js <base-ref>   (e.g. origin/master)
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PACKAGE_DIR = 'packages/agent-toolkit';

const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });

/** Compares MAJOR.MINOR.PATCH versions; returns a negative, zero or positive number. */
function compareVersions(a, b) {
  const pa = a.split('-')[0].split('.').map(Number);
  const pb = b.split('-')[0].split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) {
      return (pa[i] || 0) - (pb[i] || 0);
    }
  }
  return 0;
}

/** Returns the problems with a skills change, given the changed files, both versions and the CHANGELOG text. */
function checkBump({ changedSkillFiles, baseVersion, headVersion, changelog }) {
  if (changedSkillFiles.length === 0) {
    return [];
  }
  const errors = [];
  if (compareVersions(headVersion, baseVersion) <= 0) {
    errors.push(
      `skills changed (${changedSkillFiles.length} file(s)) but the agent-toolkit version is still ${headVersion}; bump it in ${PACKAGE_DIR}/package.json`,
    );
  }
  const heading = new RegExp(`^## ${headVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm');
  if (!heading.test(changelog)) {
    errors.push(`${PACKAGE_DIR}/CHANGELOG.md has no '## ${headVersion}' entry`);
  }
  return errors;
}

module.exports = { checkBump, compareVersions };

if (require.main === module) {
  const base = process.argv[2];
  if (!base) {
    console.error('usage: check-skills-version-bump.js <base-ref>');
    process.exit(2);
  }
  const repo = git(path.join(__dirname, '..'), 'rev-parse', '--show-toplevel').trim();
  const changedSkillFiles = git(repo, 'diff', '--name-only', `${base}...HEAD`, '--', `${PACKAGE_DIR}/skills`)
    .split('\n')
    .filter(Boolean);
  const baseVersion = JSON.parse(git(repo, 'show', `${base}:${PACKAGE_DIR}/package.json`)).version;
  const headVersion = JSON.parse(fs.readFileSync(path.join(repo, PACKAGE_DIR, 'package.json'), 'utf8')).version;
  const changelog = fs.readFileSync(path.join(repo, PACKAGE_DIR, 'CHANGELOG.md'), 'utf8');

  const errors = checkBump({ changedSkillFiles, baseVersion, headVersion, changelog });
  for (const e of errors) {
    console.error(`error  ${e}`);
  }
  if (changedSkillFiles.length === 0) {
    console.log('No skill changes.');
  } else if (errors.length === 0) {
    console.log(`Skills changed; agent-toolkit ${baseVersion} -> ${headVersion} with a CHANGELOG entry.`);
  }
  process.exit(errors.length ? 1 : 0);
}
