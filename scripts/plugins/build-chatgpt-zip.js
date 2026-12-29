#!/usr/bin/env node
// Builds the zip that is uploaded to OpenAI as the ChatGPT plugin.
//
// The zip holds the manifest, mcp.json and assets from plugins/chatgpt, and the skills listed in its skills.json,
// taken straight from packages/agent-toolkit/skills/. No copy of the skills is committed.
//
// Usage: node scripts/plugins/build-chatgpt-zip.js <output-dir>    (prints the path of the zip; needs `zip`)
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { expectedSkills, readTree } = require('./build-plugins');
const { VERSION, changelogHas } = require('./check-plugin-versions');

const PLUGIN = 'chatgpt';
const MANIFEST = '.codex-plugin/plugin.json';
// A fixed date, so the same files always give the same zip. It is the earliest one the zip format can hold.
const DATE = new Date('1980-01-01T00:00:00Z');

/** Returns the plugin's name and version, and every file of the zip keyed by its path in it. */
function chatgptFiles(root) {
  const dir = path.join(root, 'plugins', PLUGIN);
  const read = (rel) => fs.readFileSync(path.join(dir, rel));
  const manifest = JSON.parse(read(MANIFEST).toString());
  const { name, version } = manifest;
  if (!VERSION.test(version)) {
    throw new Error(`${PLUGIN}: version '${version}' in plugin.json must be MAJOR.MINOR.PATCH`);
  }
  if (!changelogHas(read('CHANGELOG.md').toString(), version)) {
    throw new Error(`${PLUGIN}: CHANGELOG.md has no '## [${version}]' entry`);
  }

  const files = new Map([
    [MANIFEST, read(MANIFEST)],
    ['mcp.json', read('mcp.json')],
  ]);
  readTree(path.join(dir, 'assets'), 'assets', files);
  for (const [rel, content] of expectedSkills(root, PLUGIN)) {
    files.set(`skills/${rel}`, content);
  }
  for (const key of ['logo', 'composerIcon']) {
    const icon = manifest.interface?.[key];
    if (icon && !files.has(path.posix.normalize(icon))) {
      throw new Error(`${PLUGIN}: plugin.json sets ${key} to ${icon}, which is not in the zip`);
    }
  }
  return { name, version, files };
}

function buildChatgptZip(root, outDir) {
  const { name, version, files } = chatgptFiles(root);
  const zip = path.resolve(outDir, `${name}-${version}.zip`);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'chatgpt-zip-'));
  try {
    for (const [rel, content] of files) {
      const file = path.join(staging, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
      fs.chmodSync(file, 0o644);
      fs.utimesSync(file, DATE, DATE);
    }
    fs.mkdirSync(path.dirname(zip), { recursive: true });
    // `zip` adds to an existing archive, which would keep files that are no longer shipped.
    fs.rmSync(zip, { force: true });
    execFileSync('zip', ['-X', '-q', zip, '-@'], {
      cwd: staging,
      input: [...files.keys()].sort().join('\n'),
      env: { ...process.env, TZ: 'UTC' },
      stdio: ['pipe', 'inherit', 'inherit'],
    });
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  return zip;
}

module.exports = { buildChatgptZip };

if (require.main === module) {
  const [outDir, ...rest] = process.argv.slice(2);
  if (!outDir || rest.length > 0) {
    console.error('usage: node scripts/plugins/build-chatgpt-zip.js <output-dir>');
    process.exit(2);
  }
  try {
    console.log(buildChatgptZip(path.resolve(__dirname, '..', '..'), outDir));
  } catch (e) {
    console.error(`error  ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
