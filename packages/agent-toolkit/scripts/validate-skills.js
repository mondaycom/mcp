#!/usr/bin/env node
// Validates the skills shipped in this package (skills/<collection>/<skill>/).
//
// The structural rules match the loader the hosted MCP server uses (createSkillsFromDirectory in
// @mondaydotcomorg/mcp), so a skill that passes here also loads there. The content checks come from the
// Gemini partner rules (check-skills.js in mondaycom/gemini-plugin) and apply to every skill, because
// the content is public and a model follows it.
//
// Runs in CI and as the prepack hook, so `npm publish` fails on a broken skill.
//
// Usage: node scripts/validate-skills.js [skills-root]
'use strict';
const fs = require('fs');
const path = require('path');
const { parse } = require('yaml');

const SKILL_FILE = 'SKILL.md';
const MAX_FILES = 512;
const MAX_BYTES = 16 * 1024 * 1024;
const MAX_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;
// Host limits on SKILL.md itself: Gemini's partner rules (at most 500 lines, a body under 3,000 words) and
// Antigravity, which truncates a SKILL.md at 24,000 bytes. Longer material belongs in references/.
const MAX_SKILL_FILE_BYTES = 24000;
const MAX_SKILL_FILE_LINES = 500;
const MAX_BODY_WORDS = 3000;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const URI_SEGMENT = /^[A-Za-z0-9._~-]+$/;
const ROOT_FILES = new Set(['README.md']);
// npm always leaves these out of the tarball, so the published skill would be missing them.
const NPM_EXCLUDED = /^(\.npmrc|package-lock\.json|npm-debug\.log|config\.gypi|CVS|.*\.orig)$/;

const CONTENT_CHECKS = [
  [/mcp__/, "contains 'mcp__'; use plain tool names (host-specific ids are added at build time)"],
  // Zero-width and bidi controls (including the U+2066-2069 isolates), and Unicode Tag characters, which models read but people can't see.
  [/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/u, 'contains invisible Unicode characters'],
  [/<\/?(IMPORTANT|SYSTEM)>/i, 'contains a hidden <IMPORTANT>/<SYSTEM> directive'],
  [
    /\b(brew install|npm (i|install)\b|npx |pip3? install|curl [^\n]*\|\s*(ba|z)?sh|wget [^\n]*\|\s*(ba|z)?sh)/i,
    'contains a local install command',
  ],
];

function parseFrontmatter(text) {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) {
    return { error: `${SKILL_FILE} must start with YAML frontmatter between '---' lines` };
  }
  let data;
  try {
    data = parse(match[1]);
  } catch (e) {
    return { error: `invalid YAML frontmatter: ${e instanceof Error ? e.message : e}` };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { error: 'frontmatter must be a YAML map' };
  }
  return { data, body: text.slice(match[0].length) };
}

/** Directory entries sorted by name, so results don't depend on the file system's order. */
function listDir(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function decodeUtf8(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** Lists every file of a skill, reporting what the gateway loader would reject or silently skip. */
function walkSkill(dir, rel, err, out) {
  for (const entry of listDir(dir)) {
    const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      err(entryRel, 'is a symlink, which is not allowed');
    } else if (entry.name.startsWith('.')) {
      err(entryRel, 'is a dotfile; the MCP server skips it, so plugins and the server would differ');
    } else if (NPM_EXCLUDED.test(entry.name)) {
      err(entryRel, 'is a file name npm never publishes, so the packaged skill would not have it');
    } else if (!URI_SEGMENT.test(entry.name)) {
      err(entryRel, "has characters not allowed in a skill URI (letters, digits, '.', '_', '~', '-')");
    } else if (entry.isDirectory()) {
      walkSkill(full, entryRel, err, out);
    } else if (entry.isFile()) {
      if (rel && entry.name === SKILL_FILE) {
        err(entryRel, `only the skill folder itself may hold a ${SKILL_FILE}; a nested one looks like a separate skill`);
      }
      out.push({ rel: entryRel, full });
    } else {
      err(entryRel, 'is not a regular file or folder');
    }
  }
}

function validateSkill(collectionDir, collection, folder, report) {
  const where = `${collection}/${folder}`;
  const err = (rel, msg) => report(rel ? `${where}/${rel}` : where, msg);

  if (!NAME.test(folder) || folder.length > MAX_NAME_LENGTH) {
    err('', `folder name must be lowercase letters, digits and single hyphens, at most ${MAX_NAME_LENGTH} characters`);
  }

  const files = [];
  walkSkill(path.join(collectionDir, folder), '', err, files);
  if (files.length > MAX_FILES) {
    err('', `has ${files.length} files, more than ${MAX_FILES}`);
  }
  let total = 0;
  for (const file of files) {
    total += fs.statSync(file.full).size;
  }
  if (total > MAX_BYTES) {
    err('', 'files total more than the 16 MiB limit');
  }

  let name;
  const skillFile = files.find((f) => f.rel === SKILL_FILE);
  if (!skillFile) {
    err('', `missing ${SKILL_FILE}`);
  } else {
    const skillText = fs.readFileSync(skillFile.full, 'utf8');
    const bytes = Buffer.byteLength(skillText);
    const lines = skillText.split('\n').length;
    if (bytes > MAX_SKILL_FILE_BYTES) {
      err(SKILL_FILE, `is ${bytes} bytes, max ${MAX_SKILL_FILE_BYTES}; move detail into references/`);
    }
    if (lines > MAX_SKILL_FILE_LINES) {
      err(SKILL_FILE, `has ${lines} lines, max ${MAX_SKILL_FILE_LINES}; move detail into references/`);
    }
    const fm = parseFrontmatter(skillText);
    if (fm.error) {
      err(SKILL_FILE, fm.error);
    } else {
      for (const key of ['name', 'description']) {
        const value = fm.data[key];
        if (typeof value !== 'string' || value.trim() === '') {
          err(SKILL_FILE, `frontmatter '${key}' is required and must be a non-empty string`);
        }
      }
      if (typeof fm.data.name === 'string') {
        name = fm.data.name;
        if (name !== folder) {
          err(SKILL_FILE, `frontmatter name '${name}' must equal the folder name`);
        }
      }
      if (typeof fm.data.description === 'string' && fm.data.description.length > MAX_DESCRIPTION_LENGTH) {
        err(SKILL_FILE, `description is ${fm.data.description.length} characters, max ${MAX_DESCRIPTION_LENGTH}`);
      }
      const words = fm.body.split(/\s+/).filter(Boolean).length;
      if (words >= MAX_BODY_WORDS) {
        err(SKILL_FILE, `body has ${words} words, it must stay under ${MAX_BODY_WORDS}; move detail into references/`);
      }
      if ('allowed-tools' in fm.data) {
        err(SKILL_FILE, "frontmatter 'allowed-tools' is host-specific; put it in the plugin's allowed-tools.json");
      }
    }
  }

  for (const file of files) {
    const decoded = decodeUtf8(fs.readFileSync(file.full));
    if (decoded === undefined) {
      continue;
    }
    // A leading byte-order mark is allowed (the frontmatter parser accepts it); only invisible characters inside the text count.
    const text = decoded.replace(/^\uFEFF/, '');
    for (const [pattern, msg] of CONTENT_CHECKS) {
      if (pattern.test(text)) {
        err(file.rel, msg);
      }
    }
  }
  return name ?? folder;
}

/**
 * Validates every skill under `root` (skills/<collection>/<skill>/SKILL.md).
 * Returns the problems found and the number of skills checked. A missing root is not an error.
 */
function validateSkills(root) {
  const errors = [];
  const report = (where, msg) => errors.push(`${where}: ${msg}`);
  if (!fs.existsSync(root)) {
    return { errors, skillCount: 0 };
  }

  const seen = new Map();
  let skillCount = 0;
  for (const entry of listDir(root)) {
    // Like the MCP server's loader, ignore dot-entries (.DS_Store and the like) outside skill folders.
    if (entry.name.startsWith('.')) {
      continue;
    }
    if (entry.isSymbolicLink()) {
      report(entry.name, 'is a symlink, which is not allowed');
      continue;
    }
    if (!entry.isDirectory()) {
      if (!(entry.isFile() && ROOT_FILES.has(entry.name))) {
        report(entry.name, 'only collection folders (and README.md) belong in the skills root');
      }
      continue;
    }
    if (!NAME.test(entry.name)) {
      report(entry.name, 'collection folder name must be lowercase letters, digits and single hyphens');
    }
    const collectionDir = path.join(root, entry.name);
    for (const skill of listDir(collectionDir)) {
      if (skill.name.startsWith('.')) {
        continue;
      }
      if (skill.isSymbolicLink()) {
        report(`${entry.name}/${skill.name}`, 'is a symlink, which is not allowed');
        continue;
      }
      if (!skill.isDirectory()) {
        report(`${entry.name}/${skill.name}`, 'only skill folders belong in a collection');
        continue;
      }
      skillCount++;
      const name = validateSkill(collectionDir, entry.name, skill.name, report);
      const other = seen.get(name);
      if (other) {
        report(
          `${entry.name}/${skill.name}`,
          `skill name '${name}' is also used by ${other}; names must be unique across collections`,
        );
      } else {
        seen.set(name, `${entry.name}/${skill.name}`);
      }
    }
  }
  return { errors, skillCount };
}

module.exports = { validateSkills };

if (require.main === module) {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'skills'));
  const { errors, skillCount } = validateSkills(root);
  for (const e of errors) {
    console.error(`error  ${e}`);
  }
  console.log(
    `${skillCount} skill(s) checked in ${path.relative(process.cwd(), root) || '.'}, ${errors.length} error(s)`,
  );
  process.exit(errors.length ? 1 : 0);
}
