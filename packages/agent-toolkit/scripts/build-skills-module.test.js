const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildSkillsModule } = require('./build-skills-module');

const PACKAGE_SKILLS = path.join(__dirname, '..', 'skills');
const SKILL_MD = '---\nname: board-setup\ndescription: Set up a board.\n---\n\n# Board setup\n';

describe('buildSkillsModule', () => {
  let tmp;
  let root;
  let dist;

  const write = (rel, content) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  const load = () => require(path.join(dist, 'cjs/skills/index.js')).skills;

  /** Every file under `dir` as bytes, by relative path. */
  const readTree = (dir, rel = '') =>
    fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((entry) => {
      const entryRel = path.posix.join(rel, entry.name);
      return entry.isDirectory() ? readTree(dir, entryRel) : [[entryRel, fs.readFileSync(path.join(dir, entryRel))]];
    });

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-module-'));
    root = path.join(tmp, 'skills');
    dist = path.join(tmp, 'dist');
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("exports every file of this package's skills, byte for byte", () => {
    const count = buildSkillsModule(PACKAGE_SKILLS, dist);

    const exported = Object.entries(load()).flatMap(([skill, files]) =>
      Object.entries(files).map(([rel, text]) => [`${skill}/${rel}`, Buffer.from(text)]),
    );
    const source = readTree(PACKAGE_SKILLS).filter(([rel]) => /^[^./][^/]*\//.test(rel));
    expect(count).toBeGreaterThan(0);
    expect(new Map(exported)).toEqual(new Map(source));
  });

  it('keeps a byte-order mark, CRLF line endings and template characters', () => {
    const text = '\uFEFF`${x}` \\n "quoted"\r\n\u2028';
    write('board-setup/SKILL.md', SKILL_MD);
    write('board-setup/references/odd.md', text);

    buildSkillsModule(root, dist);

    expect(load()).toEqual({ 'board-setup': { 'SKILL.md': SKILL_MD, 'references/odd.md': text } });
  });

  it('writes the same data and types for both module formats', () => {
    write('board-setup/SKILL.md', SKILL_MD);

    buildSkillsModule(root, dist);

    const read = (rel) => fs.readFileSync(path.join(dist, rel), 'utf8');
    const esm = read('esm/skills/index.js')
      .replace(/^export const skills = /, '')
      .replace(/;\n$/, '');
    expect(JSON.parse(esm)).toEqual(load());
    expect(read('esm/skills/index.d.ts')).toBe(read('cjs/skills/index.d.ts'));
  });

  it('ignores a README.md and dot-entries in the skills root', () => {
    write('README.md', '# Skills\n');
    write('.cache/file.md', 'x');
    write('board-setup/SKILL.md', SKILL_MD);

    buildSkillsModule(root, dist);

    expect(Object.keys(load())).toEqual(['board-setup']);
  });

  it('fails when there are no skills', () => {
    expect(() => buildSkillsModule(root, dist)).toThrow('no skills found');
  });

  it('fails on an invalid skill', () => {
    write('board-setup/SKILL.md', '# No frontmatter\n');
    expect(() => buildSkillsModule(root, dist)).toThrow('board-setup/SKILL.md');
  });

  it('fails on a binary file, which the module cannot hold as text', () => {
    write('board-setup/SKILL.md', SKILL_MD);
    write('board-setup/assets/icon.png', Buffer.from([0x89, 0x50, 0xff]));
    expect(() => buildSkillsModule(root, dist)).toThrow('board-setup/assets/icon.png');
  });
});
