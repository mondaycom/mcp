#!/usr/bin/env node
// Writes the `@mondaydotcomorg/agent-toolkit/skills` entry point: the text of every file under skills/, as a module.
//
// Some deployments remove Markdown files from node_modules, so a server can't rely on reading skills/ from the
// installed package. JavaScript files are always kept.
//
// Runs after rollup in `npm run build`.
//
// Usage: node scripts/build-skills-module.js
'use strict';
const fs = require('fs');
const path = require('path');
const { validateSkills } = require('./validate-skills');

const TYPES = `/** The text of each file in a skill, by its path in the skill folder: 'SKILL.md', 'references/tool-guide.md'. */
export type SkillFiles = Readonly<Record<string, string>>;
/** Every skill in this package, by folder name. */
export declare const skills: Readonly<Record<string, SkillFiles>>;
`;

/** Reads a skill's files, in a fixed order. ignoreBOM keeps a leading byte-order mark, so the text matches the file. */
function readSkill(dir, rel = '', files = {}) {
  for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
    const entryRel = rel ? `${rel}/${name}` : name;
    const full = path.join(dir, entryRel);
    if (fs.statSync(full).isDirectory()) {
      readSkill(dir, entryRel, files);
    } else {
      files[entryRel] = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(full));
    }
  }
  return files;
}

/** Reads every skill under `root`, and throws if there are none or one is invalid. */
function readSkills(root) {
  const { errors, skillCount } = validateSkills(root);
  if (errors.length > 0) {
    throw new Error(`invalid skills:\n${errors.join('\n')}`);
  }
  if (skillCount === 0) {
    throw new Error(`no skills found in ${root}`);
  }
  const folders = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
  return Object.fromEntries(folders.map((folder) => [folder, readSkill(path.join(root, folder))]));
}

/**
 * Writes the module and its types under `dist`.
 *
 * CommonJS only: this package has no `"type": "module"`, so Node before 20.19 can't load a `.js` file with `export` in
 * it. Both `import { skills }` and `require` can load this one.
 */
function buildSkillsModule(root, dist) {
  const skills = readSkills(root);
  const json = JSON.stringify(skills, null, 2);
  const dir = path.join(dist, 'cjs', 'skills');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'index.js'),
    `'use strict';\nObject.defineProperty(exports, '__esModule', { value: true });\nexports.skills = ${json};\n`,
  );
  fs.writeFileSync(path.join(dir, 'index.d.ts'), TYPES);
  return Object.keys(skills).length;
}

module.exports = { buildSkillsModule };

if (require.main === module) {
  const pkg = path.join(__dirname, '..');
  const count = buildSkillsModule(path.join(pkg, 'skills'), path.join(pkg, 'dist'));
  console.log(`${count} skill(s) written to dist/cjs/skills`);
}
