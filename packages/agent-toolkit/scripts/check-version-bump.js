#!/usr/bin/env node
// Fails when a change under packages/agent-toolkit/ comes without a new agent-toolkit version and a
// CHANGELOG entry for it. Every merge that touches packages/agent-toolkit publishes it (npm_publish.yml), so
// an unbumped version fails to publish, and the change (a skill, a tool, anything) never reaches npm.
//
// Usage: node scripts/check-version-bump.js <base-ref>   (e.g. origin/master)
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

/** Returns the problems with a change, given the changed package files, both versions and the CHANGELOG text. */
function checkBump({ changedFiles, baseVersion, headVersion, changelog }) {
  if (changedFiles.length === 0) {
    return [];
  }
  const errors = [];
  if (compareVersions(headVersion, baseVersion) <= 0) {
    errors.push(
      `${changedFiles.length} file(s) changed under ${PACKAGE_DIR} but the agent-toolkit version is still ${headVersion}; bump it in ${PACKAGE_DIR}/package.json`,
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
    console.error('usage: check-version-bump.js <base-ref>');
    process.exit(2);
  }
  const repo = git(path.join(__dirname, '..'), 'rev-parse', '--show-toplevel').trim();
  const changedFiles = git(repo, 'diff', '--name-only', `${base}...HEAD`, '--', PACKAGE_DIR)
    .split('\n')
    .filter(Boolean);
  const baseVersion = JSON.parse(git(repo, 'show', `${base}:${PACKAGE_DIR}/package.json`)).version;
  const headVersion = JSON.parse(fs.readFileSync(path.join(repo, PACKAGE_DIR, 'package.json'), 'utf8')).version;
  const changelog = fs.readFileSync(path.join(repo, PACKAGE_DIR, 'CHANGELOG.md'), 'utf8');

  const errors = checkBump({ changedFiles, baseVersion, headVersion, changelog });
  for (const e of errors) {
    console.error(`error  ${e}`);
  }
  if (changedFiles.length === 0) {
    console.log(`No changes under ${PACKAGE_DIR}.`);
  } else if (errors.length === 0) {
    console.log(`agent-toolkit ${baseVersion} -> ${headVersion} with a CHANGELOG entry.`);
  }
  process.exit(errors.length ? 1 : 0);
}
