'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, describe, it } = require('node:test');
const { buildPlugin, checkPlugin, generatedPlugins } = require('./build-plugins');
const { buildChatgptZip } = require('./build-chatgpt-zip');
const { checkGeminiPlugin } = require('./check-gemini-plugin');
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
      'plugins/demo/skills/boards/SKILL.md differs from what the build writes from packages/agent-toolkit/skills',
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

describe('the Gemini plugin', () => {
  const manifest = {
    name: 'monday-work-management',
    displayName: 'monday.com',
    version: '1.1.0',
    description: 'Demo',
    author: { url: 'https://monday.com' },
    skills: ['./.gemini-plugin/skills/monday-boards/SKILL.md', './.gemini-plugin/skills/monday-docs/SKILL.md'],
    mcpServers: './.gemini-plugin/.mcp.json',
  };
  const writeServer = (url) => write('.gemini-plugin/.mcp.json', { mcpServers: { monday: { type: 'http', url } } });

  beforeEach(() => {
    write('.gemini-plugin/skills.json', { prefix: 'monday-', skills: ['boards', 'docs'] });
    write('.gemini-plugin/plugin.json', manifest);
    writeServer('https://mcp.monday.com/mcp');
    write('.gemini-plugin/README.md', 'readme');
    write('.gemini-plugin/CHANGELOG.md', '## 1.1.0');
    write('LICENSE', 'license');
  });

  it('stays checked even with a Codex manifest in its folder', () => {
    write('.gemini-plugin/.codex-plugin/plugin.json', {});
    assert.ok(generatedPlugins(root).includes('.gemini-plugin'));
  });

  it('gets the prefix on folders, names and mentions of its skills, and nowhere else', () => {
    write(
      'packages/agent-toolkit/skills/boards/SKILL.md',
      'name: boards\nUse `docs`, not (docs). See https://x.com/docs, docs-old, my-docs, monday-docs and mydocs.',
    );
    assert.deepEqual(generatedPlugins(root), ['.gemini-plugin', 'demo']);
    buildPlugin(root, '.gemini-plugin');
    assert.equal(
      read('.gemini-plugin/skills/monday-boards/SKILL.md'),
      'name: monday-boards\nUse `monday-docs`, not (monday-docs). See https://x.com/docs, docs-old, my-docs, monday-docs and mydocs.',
    );
    assert.equal(read('.gemini-plugin/skills/monday-boards/references/a.md'), 'a');
    assert.equal(exists('.gemini-plugin/skills/boards'), false);
    assert.deepEqual(checkPlugin(root, '.gemini-plugin'), []);
  });

  it('rejects a bad prefix', () => {
    write('.gemini-plugin/skills.json', { prefix: '../', skills: ['boards'] });
    assert.throws(() => buildPlugin(root, '.gemini-plugin'), /has prefix '\.\.\/'/);
  });

  it("passes Google's manifest rules, and reports what breaks them", () => {
    assert.deepEqual(checkGeminiPlugin(root), []);
    for (const [change, message] of [
      [{ name: 'monday-other' }, /name must stay 'monday-work-management'/],
      [{ name: undefined }, /missing 'name'/],
      [{ displayName: undefined }, /missing 'displayName'/],
      [{ skills: manifest.skills.slice(1) }, /'skills' must be/],
      [{ author: { url: 'monday' } }, /author\.url must be a URL/],
      [{ author: { url: 'https://other.com' } }, /mcp\.monday\.com is not under other\.com/],
      [{ mcpServers: './nope.json' }, /nope\.json/],
    ]) {
      write('.gemini-plugin/plugin.json', { ...manifest, ...change });
      assert.match(checkGeminiPlugin(root).join(), message);
    }
    write('.gemini-plugin/plugin.json', manifest);
    writeServer('http://mcp.monday.com/mcp');
    assert.match(checkGeminiPlugin(root).join(), /must use https/);
    writeServer('https://evilmonday.com/mcp');
    assert.match(checkGeminiPlugin(root).join(), /evilmonday\.com is not under monday\.com/);
    write('.gemini-plugin/.mcp.json', {
      mcpServers: { monday: { type: 'stdio', command: 'npx', url: 'https://mcp.monday.com/mcp' } },
    });
    assert.match(checkGeminiPlugin(root).join(), /must be a remote server/);
    fs.rmSync(path.join(root, '.gemini-plugin/README.md'));
    assert.match(checkGeminiPlugin(root).join(), /\.gemini-plugin\/README\.md is missing/);
    write('.gemini-plugin/skills.json', { skills: ['boards', 'docs'] });
    assert.match(checkGeminiPlugin(root).join(), /prefix must be 'monday-'/);
    write('.gemini-plugin/.mcp.json', {});
    assert.match(checkGeminiPlugin(root).join(), /lists no servers/);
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

  it('checks the Gemini plugin without a marketplace entry', () => {
    const setGemini = (version) => {
      write('.gemini-plugin/plugin.json', { name: 'monday-demo', version });
      write('.gemini-plugin/CHANGELOG.md', `## ${version}\n`);
    };
    setVersion('0.3.0');
    write('.gemini-plugin/skills.json', { prefix: 'monday-', skills: ['boards'] });
    setGemini('1.1.0');
    commit();
    assert.deepEqual(checkRepo(root, 'HEAD~1'), []);
    write('.gemini-plugin/skills/monday-boards/SKILL.md', 'changed');
    commit();
    assert.match(checkRepo(root, 'HEAD~1').join(), /1\.1\.0 to 1\.1\.0; raise it in plugin\.json$/);
    setGemini('1.1.1');
    commit();
    assert.deepEqual(checkRepo(root, 'HEAD~2'), []);
    fs.rmSync(path.join(root, '.gemini-plugin/skills.json'));
    commit();
    assert.match(checkRepo(root, 'HEAD~1').join(), /\.gemini-plugin\/skills\.json was removed/);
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
