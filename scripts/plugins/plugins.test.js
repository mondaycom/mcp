'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, describe, it } = require('node:test');
const { buildPlugin, checkPlugin, generatedPlugins } = require('./build-plugins');
const { buildChatgptZip } = require('./build-chatgpt-zip');
const { checkRepo } = require('./check-plugin-versions');

let root;
const write = (rel, content) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
};
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(root, rel));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'plugins-test-'));
  write('packages/agent-toolkit/skills/boards/SKILL.md', 'boards');
  write('packages/agent-toolkit/skills/boards/references/a.md', 'a');
  write('packages/agent-toolkit/skills/docs/SKILL.md', 'docs');
  write('plugins/demo/skills.json', { skills: ['boards'] });
  write('plugins/by-hand/skills/x/SKILL.md', 'x');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('build-plugins', () => {
  it('only generates plugins that have a skills.json', () => {
    assert.deepEqual(generatedPlugins(root), ['demo']);
  });

  it('copies the listed skills and removes what is no longer listed', () => {
    write('plugins/demo/skills/old/SKILL.md', 'old');
    buildPlugin(root, 'demo');
    assert.equal(read('plugins/demo/skills/boards/references/a.md'), 'a');
    assert.equal(exists('plugins/demo/skills/docs'), false);
    assert.equal(exists('plugins/demo/skills/old'), false);
    assert.deepEqual(checkPlugin(root, 'demo'), []);
  });

  it('reports edited, missing and extra files', () => {
    buildPlugin(root, 'demo');
    write('plugins/demo/skills/boards/SKILL.md', 'edited');
    fs.rmSync(path.join(root, 'plugins/demo/skills/boards/references/a.md'));
    write('plugins/demo/skills/boards/extra.md', 'extra');
    assert.deepEqual(checkPlugin(root, 'demo'), [
      'plugins/demo/skills/boards/SKILL.md differs from packages/agent-toolkit/skills/boards/SKILL.md',
      'plugins/demo/skills/boards/extra.md is not in any skill this plugin ships',
      'plugins/demo/skills/boards/references/a.md is missing',
    ]);
  });

  it('rejects unknown, repeated and empty skill lists without touching the copies', () => {
    buildPlugin(root, 'demo');
    for (const [skills, message] of [
      [['nope'], /lists 'nope'/],
      [['../skills/boards'], /lists '\.\.\/skills\/boards'/],
      [['boards', 'boards'], /twice/],
      [[], /non-empty/],
    ]) {
      write('plugins/demo/skills.json', { skills });
      assert.throws(() => buildPlugin(root, 'demo'), message);
    }
    assert.equal(read('plugins/demo/skills/boards/SKILL.md'), 'boards');
  });
});

describe('build-chatgpt-zip', () => {
  const manifest = { name: 'monday-com', version: '2.2.0', interface: { logo: './assets/logo.png' } };
  const list = (zip) => execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).trim().split('\n');
  const build = () => buildChatgptZip(root, path.join(root, 'out'));

  beforeEach(() => {
    write('plugins/chatgpt/.codex-plugin/plugin.json', manifest);
    write('plugins/chatgpt/mcp.json', {});
    write('plugins/chatgpt/assets/logo.png', 'logo');
    write('plugins/chatgpt/skills.json', { skills: ['boards'] });
    write('plugins/chatgpt/CHANGELOG.md', '## [2.2.0] — 2026-12-29\n');
  });

  it('puts only the plugin files and the listed skills at the root of the zip', () => {
    const zip = build();
    assert.equal(path.basename(zip), 'monday-com-2.2.0.zip');
    assert.deepEqual(list(zip), [
      '.codex-plugin/plugin.json',
      'assets/logo.png',
      'mcp.json',
      'skills/boards/SKILL.md',
      'skills/boards/references/a.md',
    ]);
    assert.equal(execFileSync('unzip', ['-p', zip, 'skills/boards/SKILL.md'], { encoding: 'utf8' }), 'boards');
  });

  it('dates every file 1980-01-01, so the same files give the same zip', () => {
    const zip = build();
    const first = fs.readFileSync(zip);
    const dates = execFileSync('unzip', ['-Z', '-T', zip], { encoding: 'utf8' }).match(/\b\d{8}\.\d{6}\b/g);
    assert.deepEqual(dates, Array(list(zip).length).fill('19800101.000000'));
    assert.deepEqual(fs.readFileSync(build()), first);
  });

  it('drops what is no longer listed', () => {
    build();
    write('plugins/chatgpt/skills.json', { skills: ['docs'] });
    assert.equal(list(build()).includes('skills/boards/SKILL.md'), false);
  });

  it('rejects a version without a CHANGELOG entry, a bad version, a missing logo and an unknown skill', () => {
    write('plugins/chatgpt/.codex-plugin/plugin.json', { ...manifest, version: '2.3.0' });
    assert.throws(build, /no '## \[2\.3\.0\]' entry/);
    write('plugins/chatgpt/.codex-plugin/plugin.json', { ...manifest, version: '2.3' });
    assert.throws(build, /must be MAJOR\.MINOR\.PATCH/);
    write('plugins/chatgpt/.codex-plugin/plugin.json', { ...manifest, interface: { logo: './assets/x.png' } });
    assert.throws(build, /which is not in the zip/);
    write('plugins/chatgpt/.codex-plugin/plugin.json', manifest);
    write('plugins/chatgpt/skills.json', { skills: ['nope'] });
    assert.throws(build, /lists 'nope'/);
  });

  it('is left out of the plugins with committed copies, unless it is a Claude plugin too', () => {
    assert.deepEqual(generatedPlugins(root), ['demo']);
    write('plugins/demo/.codex-plugin/plugin.json', {});
    write('plugins/demo/.claude-plugin/plugin.json', {});
    assert.deepEqual(generatedPlugins(root), ['demo']);
  });
});

describe('check-plugin-versions', () => {
  const git = (...args) =>
    execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      encoding: 'utf8',
      // Keeps the developer's own hooks and commit signing out of the tests.
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' },
    });
  const commit = () => {
    git('add', '-A');
    git('commit', '-qm', 'x');
  };
  const setVersion = (version, marketplaceVersion = version) => {
    write('plugins/demo/.claude-plugin/plugin.json', { name: 'demo', version });
    write('.claude-plugin/marketplace.json', {
      plugins: [{ name: 'demo', source: './plugins/demo', version: marketplaceVersion }],
    });
    write('plugins/demo/CHANGELOG.md', `# Changelog\n\n## [${version}] — 2026-12-27\n`);
  };

  beforeEach(() => {
    git('init', '-q', '-b', 'main');
    write('README.md', 'start');
    git('add', 'README.md');
    git('commit', '-qm', 'start');
  });

  it('accepts a new plugin at any version', () => {
    setVersion('0.3.0');
    commit();
    assert.deepEqual(checkRepo(root, 'HEAD~1'), []);
  });

  it('needs a higher version when a file of the plugin changed', () => {
    setVersion('0.9.0');
    commit();
    write('plugins/demo/skills/boards/SKILL.md', 'changed');
    commit();
    assert.match(checkRepo(root, 'HEAD~1').join(), /version went from 0\.9\.0 to 0\.9\.0/);
    setVersion('0.10.0');
    commit();
    assert.deepEqual(checkRepo(root, 'HEAD~2'), []);
  });

  it('rejects a lower version, and a base version it cannot compare', () => {
    setVersion('0.3.0');
    commit();
    setVersion('0.2.9');
    commit();
    assert.match(checkRepo(root, 'HEAD~1').join(), /version went from 0\.3\.0 to 0\.2\.9/);
    setVersion('0.4.0-beta');
    commit();
    setVersion('0.4.0');
    commit();
    assert.match(checkRepo(root, 'HEAD~1').join(), /can't compare 0\.4\.0 with the base version '0\.4\.0-beta'/);
  });

  it('ignores a release made on the base after the branch was cut', () => {
    setVersion('0.3.0');
    commit();
    git('checkout', '-qb', 'feature');
    write('README.md', 'changed');
    commit();
    git('checkout', '-q', 'main');
    setVersion('0.4.0');
    commit();
    git('checkout', '-q', 'feature');
    assert.deepEqual(checkRepo(root, 'main'), []);
  });

  it('rejects removing a plugin but not its marketplace entry', () => {
    setVersion('0.3.0');
    commit();
    fs.rmSync(path.join(root, 'plugins/demo'), { recursive: true });
    commit();
    assert.match(checkRepo(root, 'HEAD~1').join(), /lists 'demo', but \.\/plugins\/demo has no/);
    write('.claude-plugin/marketplace.json', { plugins: [] });
    commit();
    assert.deepEqual(checkRepo(root, 'HEAD~2'), []);
  });

  it('rejects removing only the skills.json', () => {
    setVersion('0.3.0');
    commit();
    fs.rmSync(path.join(root, 'plugins/demo/skills.json'));
    commit();
    assert.match(checkRepo(root, 'HEAD~1').join(), /plugins\/demo\/skills\.json was removed/);
  });

  it('reports a plugin that is missing from the marketplace or has another name there', () => {
    setVersion('0.3.0');
    fs.rmSync(path.join(root, 'plugins/demo/CHANGELOG.md'));
    write('.claude-plugin/marketplace.json', { plugins: [] });
    commit();
    const errors = checkRepo(root, 'HEAD~1');
    assert.match(errors[0], /has no entry with source/);
    assert.match(errors[1], /no '## \[0\.3\.0\]' entry/);
    setVersion('0.3.0');
    write('.claude-plugin/marketplace.json', {
      plugins: [{ name: 'other', source: './plugins/demo', version: '0.3.0' }],
    });
    commit();
    assert.match(checkRepo(root, 'HEAD~2').join(), /named 'demo' in plugin\.json but 'other'/);
  });

  it('ignores changes outside the plugin', () => {
    setVersion('0.3.0');
    commit();
    write('README.md', 'changed');
    commit();
    assert.deepEqual(checkRepo(root, 'HEAD~1'), []);
  });

  it('needs the marketplace and the CHANGELOG to agree', () => {
    setVersion('0.3.0', '0.2.0');
    write('plugins/demo/CHANGELOG.md', '## [0.3.01]\n');
    commit();
    const errors = checkRepo(root, 'HEAD~1');
    assert.equal(errors.length, 2);
    assert.match(errors[0], /0\.3\.0 in plugin\.json but 0\.2\.0 in the marketplace/);
    assert.match(errors[1], /no '## \[0\.3\.0\]' entry/);
  });
});
