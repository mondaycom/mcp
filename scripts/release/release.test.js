'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, afterEach, before, beforeEach, describe, it } = require('node:test');
// A run in a fork sets this to the fork, and the PRs below belong to mondaycom/mcp.
process.env.GITHUB_REPOSITORY = 'mondaycom/mcp';
const {
  addChangelogEntry,
  changelogSection,
  checkPr,
  commitMessage,
  compareVersions,
  levelOf,
  mergedPr,
  newestPublished,
  nextVersion,
  openRepo,
  planReleases,
  unpublishedPackages,
  writeReleases,
} = require('./release');

const titled = (title, labels = []) => ({ title, labels });

describe('versions', () => {
  it('compares numerically, not as text', () => {
    assert.ok(compareVersions('5.80.12', '5.80.9') > 0);
    assert.ok(compareVersions('5.9.0', '5.80.0') < 0);
    assert.equal(compareVersions('5.80.1', '5.80.1'), 0);
  });

  it('refuses anything but MAJOR.MINOR.PATCH', () => {
    assert.throws(() => compareVersions('5.73.0-msft-v5', '5.73.0'), /not a MAJOR\.MINOR\.PATCH/);
  });

  it('resets the lower parts', () => {
    assert.equal(nextVersion('5.81.3', 'patch'), '5.81.4');
    assert.equal(nextVersion('5.81.3', 'minor'), '5.82.0');
    assert.equal(nextVersion('5.81.3', 'major'), '6.0.0');
  });
});

describe('levelOf', () => {
  it('reads the title', () => {
    assert.equal(levelOf(titled('feat(agent-toolkit): add a tool')), 'minor');
    assert.equal(levelOf(titled('Feat: add a tool')), 'minor');
    assert.equal(levelOf(titled('fix: a bug')), 'patch');
    assert.equal(levelOf(titled('Feature board support')), 'patch');
    // Only a label gives a major.
    assert.equal(levelOf(titled('fix(agent-toolkit)!: drop Node 18')), 'minor');
  });

  it('lets a label win over the title', () => {
    assert.equal(levelOf(titled('feat: x', ['bump:patch'])), 'patch');
    assert.equal(levelOf(titled('fix: x', ['bug', 'bump:major'])), 'major');
    assert.equal(levelOf(titled('feat: x', ['bug'])), 'minor');
  });
});

describe('changelogSection', () => {
  it('takes the text up to the next section, keeping sub-headings', () => {
    const body =
      '## Summary\n\nWhy\n\n## Changelog\r\n\r\n### `search`\r\n\r\n- Filters by name\r\n\r\n## Test plan\n\n- [x] ran';
    assert.equal(changelogSection(body), '### `search`\n\n- Filters by name');
  });

  it('is empty when the section is missing or only has the template comment', () => {
    assert.equal(changelogSection(null), '');
    assert.equal(changelogSection('## Summary\n\nx'), '');
    assert.equal(changelogSection('## Changelog\n\n<!-- What changes\n\nfor users? -->\n\n## Test plan\n\nx'), '');
  });

  it('keeps # lines inside a code block and drops the generated footer', () => {
    const body =
      '## Changelog\n\n```bash\n# install\n```\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)';
    assert.equal(changelogSection(body), '```bash\n# install\n```');
  });

  it('stops at a horizontal rule', () => {
    assert.equal(changelogSection('## Changelog\n\n- a\n\n---\n\nnotes'), '- a');
  });
});

describe('changelogSection with comments and code', () => {
  const section = (text) => changelogSection(`## Changelog\n\n${text}`);

  it('keeps a comment marker inside inline code', () => {
    assert.equal(section('- Escapes `<!--` in names'), '- Escapes `<!--` in names');
  });

  it('is empty when a comment or code block never ends', () => {
    assert.equal(section('- A\n<!-- oops'), '');
    assert.equal(section('- A\n```\ncode'), '');
    assert.equal(section('- A\n\n## Test plan\n\n<!-- oops'), '- A');
  });

  it('closes a code block only with a fence at least as long', () => {
    const text = '````\n```\n## not a heading\n```\n````\n- after';
    assert.equal(section(text), text);
  });

  it('knows a code block that starts on a list line', () => {
    const text = '- ```js\n  x\n  ```\n1. ```\n   y\n   ```';
    assert.equal(section(`${text}\n\n## Test plan\n\n\`\`\`bash\nyarn test\n\`\`\`\nmore`), text);
    assert.equal(changelogSection(`## Summary\n\n${text}\n\n## Changelog\n\n- A`), '- A');
  });

  it('reads an indented heading as a heading', () => {
    assert.equal(changelogSection('  ## Changelog ##\n\n- A\n\n ## 9.9.9\n\n- B'), '- A');
  });

  it('does not let a removed comment form a new one', () => {
    assert.equal(section('- A <!<!-- x -->-- B'), '');
  });
});

describe('addChangelogEntry', () => {
  it('goes above the newest entry', () => {
    assert.equal(
      addChangelogEntry('# Changelog\n\n## 1.0.0\n\n- old\n', '1.0.1', '- new'),
      '# Changelog\n\n## 1.0.1\n\n- new\n\n## 1.0.0\n\n- old\n',
    );
  });

  it('starts an empty file, and does not read $ in the text as a pattern', () => {
    assert.equal(addChangelogEntry('', '1.0.0', "- costs $& $'"), "# Changelog\n\n## 1.0.0\n\n- costs $& $'\n");
  });
});

/** Answers fetch from a map of URL endings to JSON, with 404 for the rest. Returns the requested URLs. */
const stubFetch = (t, answers) => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    const key = Object.keys(answers).find((ending) => url.endsWith(ending));
    const answer = typeof answers[key] === 'function' ? answers[key]() : answers[key];
    return new Response(JSON.stringify(answer ?? {}), { status: answer === undefined ? 404 : 200 });
  });
  return urls;
};

describe('newestPublished', () => {
  const published = (latest, ...versions) => ({
    'dist-tags': { latest },
    versions: Object.fromEntries(versions.map((version) => [version, {}])),
  });

  it('ignores Microsoft builds, even one that took the latest tag', async (t) => {
    stubFetch(t, { '/@m%2fkit': published('5.90.0-msft-v6', '5.9.0', '5.81.2', '5.90.0-msft-v6', '5.80.0') });
    assert.equal(await newestPublished('@m/kit'), '5.81.2');
  });

  it('stays at the highest version when latest was moved back', async (t) => {
    stubFetch(t, { '/@m%2fkit': published('5.81.1', '5.81.1', '5.81.2') });
    assert.equal(await newestPublished('@m/kit'), '5.81.2');
  });

  it('is null for a package without a plain version', async (t) => {
    stubFetch(t, { '/@m%2fkit': published('1.0.0-beta.1', '1.0.0-beta.1') });
    assert.equal(await newestPublished('@m/kit'), null);
    assert.equal(await newestPublished('@m/missing'), null);
  });
});

describe('mergedPr', () => {
  const pull = (number, extra = {}) => ({
    number,
    title: `fix: ${number}`,
    body: 'text',
    labels: [{ name: 'bump:minor' }],
    merged_at: '2026-01-01T00:00:00Z',
    merge_commit_sha: `merge-${number}`,
    base: { ref: 'master', repo: { full_name: 'mondaycom/mcp' } },
    ...extra,
  });
  const skipWaits = (t) => t.mock.method(globalThis, 'setTimeout', (callback) => queueMicrotask(callback));

  it('prefers the PR whose merge made the commit', async (t) => {
    stubFetch(t, { '/commits/merge-2/pulls': [pull(1), pull(2)] });
    assert.deepEqual(await mergedPr({ sha: 'merge-2', subject: 'x' }), {
      number: 2,
      title: 'fix: 2',
      body: 'text',
      labels: ['bump:minor'],
    });
  });

  it('skips PRs that are not merged, or were merged elsewhere', async (t) => {
    const fork = { ref: 'master', repo: { full_name: 'someone/mcp' } };
    const branch = { ref: 'other', repo: { full_name: 'mondaycom/mcp' } };
    stubFetch(t, {
      '/commits/abc/pulls': [pull(1, { merged_at: null }), pull(2, { base: fork }), pull(3, { base: branch }), pull(4)],
    });
    assert.equal((await mergedPr({ sha: 'abc', subject: 'x' })).number, 4);
  });

  it('falls back to the number in a squash title', async (t) => {
    stubFetch(t, { '/commits/abc/pulls': [], '/pulls/7': pull(7) });
    assert.equal((await mergedPr({ sha: 'abc', subject: 'fix: x (#7)' })).number, 7);
  });

  it('does not take a PR that is not merged from the title', async (t) => {
    skipWaits(t);
    stubFetch(t, { '/commits/abc/pulls': [], '/pulls/7': pull(7, { merged_at: null }) });
    assert.equal(await mergedPr({ sha: 'abc', subject: 'fix: x (#7)' }), null);
  });

  it('asks again when GitHub has not linked the commit yet', async (t) => {
    const waits = skipWaits(t);
    const answers = [[], [pull(1)]];
    stubFetch(t, { '/commits/abc/pulls': () => answers.shift() });
    assert.equal((await mergedPr({ sha: 'abc', subject: 'x' })).number, 1);
    assert.equal(waits.mock.callCount(), 1);
  });

  it('gives up after three tries, for a direct push', async (t) => {
    skipWaits(t);
    const urls = stubFetch(t, { '/commits/abc/pulls': [] });
    assert.equal(await mergedPr({ sha: 'abc', subject: 'x' }), null);
    assert.equal(urls.length, 3);
  });

  it('fails, and does not guess a patch, when GitHub answers with an error', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 500 }));
    await assert.rejects(mergedPr({ sha: 'abc', subject: 'x' }), /answered 500/);
  });
});

describe('with a repository', () => {
  let root;
  let prs;
  let npm;

  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const manifest = (name, version, extra = {}) =>
    write(`packages/${name}/package.json`, `${JSON.stringify({ name: `@m/${name}`, version, ...extra }, null, 2)}\n`);
  /** Commits everything, as the merge of `pr` when one is given. */
  const commit = (subject, pr) => {
    git('add', '-A');
    git('commit', '-q', '-m', subject);
    if (pr) {
      prs[git('rev-parse', 'HEAD')] = { title: subject, body: '', labels: [], ...pr };
    }
  };
  const services = () => ({
    newestPublished: async (name) => npm[name] || null,
    mergedPr: async ({ sha }) => prs[sha] || null,
  });
  const plan = () => planReleases(openRepo(root), services());
  const summary = async () => (await plan()).map(({ name, from, to }) => `${name} ${from} -> ${to}`);
  /** What the version job does: bump, then commit. */
  const release = async () => {
    const releases = await plan();
    writeReleases(openRepo(root), releases);
    commit(commitMessage(releases));
    return releases;
  };

  // Built once and copied, because starting git for every setup command makes the suite slow.
  let template;
  before(() => {
    root = template = fs.mkdtempSync(path.join(os.tmpdir(), 'release-template-'));
    git('init', '-q', '-b', 'master');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    git('config', 'commit.gpgsign', 'false');
    git('config', 'core.hooksPath', '/dev/null');
    manifest('kit', '1.2.3', { files: ['dist'] });
    manifest('server', '3.0.0');
    write('packages/kit/CHANGELOG.md', '# Changelog\n\n## 1.2.3\n\n- old\n');
    commit('init');
  });
  after(() => fs.rmSync(template, { recursive: true, force: true }));

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-test-'));
    fs.cpSync(template, root, { recursive: true });
    prs = {};
    npm = { '@m/kit': '1.2.3', '@m/server': '3.0.0' };
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('releases only the package that changed, once', async () => {
    write('packages/kit/src.js', '1');
    commit('feat: add a tool', { number: 1, body: '## Changelog\n\n- A tool' });

    const releases = await release();
    assert.deepEqual(
      releases.map(({ name, to, prs: numbers }) => [name, to, numbers]),
      [['kit', '1.3.0', [1]]],
    );
    assert.equal(read('packages/kit/CHANGELOG.md'), '# Changelog\n\n## 1.3.0\n\n- A tool\n\n## 1.2.3\n\n- old\n');
    assert.equal(
      read('packages/kit/package.json'),
      '{\n  "name": "@m/kit",\n  "version": "1.3.0",\n  "files": [\n    "dist"\n  ]\n}\n',
    );
    assert.equal(JSON.parse(read('packages/server/package.json')).version, '3.0.0');
    assert.deepEqual(await plan(), []);
  });

  it('releases nothing for a change outside packages/', async () => {
    write('docs/a.md', 'x');
    commit('feat: docs', { number: 1 });
    assert.deepEqual(await plan(), []);
  });

  it('joins merges that landed together, oldest first, at the highest level', async () => {
    write('packages/kit/a.js', '1');
    commit('feat: a', { number: 1, body: '## Changelog\n\n- A' });
    write('packages/kit/b.js', '1');
    write('packages/server/b.js', '1');
    commit('fix: b', { number: 2, body: '## Changelog\n\n- B' });

    const [kit, server] = await plan();
    assert.deepEqual([kit.to, kit.text, kit.prs], ['1.3.0', '- A\n\n- B', [1, 2]]);
    assert.deepEqual([server.to, server.text, server.prs], ['3.0.1', '- B', [2]]);
  });

  it('counts a PR merged as several commits once', async () => {
    const pr = { number: 7, title: 'fix: x', body: '## Changelog\n\n- X' };
    write('packages/kit/a.js', '1');
    commit('one', pr);
    write('packages/kit/a.js', '2');
    commit('two', pr);
    const [kit] = await plan();
    assert.deepEqual([kit.to, kit.text], ['1.2.4', '- X']);
  });

  it('starts from a version that was bumped by hand', async () => {
    manifest('kit', '1.2.4');
    commit('fix: by hand (1.2.4)', { number: 1 });
    assert.deepEqual(await plan(), []);
    write('packages/kit/a.js', '1');
    commit('fix: next', { number: 2 });
    assert.deepEqual(await summary(), ['kit 1.2.4 -> 1.2.5']);
  });

  it('still releases when a hand-made bump was set back by a later commit', async () => {
    manifest('kit', '1.3.0', { files: ['dist'] });
    write('packages/kit/a.js', '1');
    commit('feat: a', { number: 1 });
    manifest('kit', '1.2.3', { files: ['dist'] });
    commit('undo the bump', { number: 1, title: 'feat: a' });
    assert.deepEqual(await summary(), ['kit 1.2.3 -> 1.3.0']);
  });

  it('keeps every change when package.json was broken for a while', async () => {
    write('packages/kit/a.js', '1');
    commit('feat: a', { number: 1 });
    write('packages/kit/package.json', '{ broken');
    commit('fix: break it', { number: 2 });
    manifest('kit', '1.2.3', { files: ['dist'] });
    commit('fix: repair it', { number: 3 });
    const [release] = await plan();
    assert.equal(release.to, '1.3.0');
    assert.deepEqual(release.prs, [1, 2, 3]);
  });

  it('does not take another package.json edit for a release', async () => {
    write('packages/kit/a.js', '1');
    commit('feat: a', { number: 1 });
    manifest('kit', '1.2.3', { dependencies: { zod: '3.0.0' } });
    commit('fix: zod', { number: 2 });
    assert.deepEqual(await summary(), ['kit 1.2.3 -> 1.3.0']);
  });

  it('goes above npm when npm is ahead of the repository', async () => {
    npm['@m/kit'] = '1.4.0';
    write('packages/kit/a.js', '1');
    commit('fix: a', { number: 1 });
    assert.deepEqual(await summary(), ['kit 1.2.3 -> 1.4.1']);
  });

  it('releases and publishes when a Microsoft build took the latest tag', async (t) => {
    const doc = { 'dist-tags': { latest: '1.9.0-msft-v1' }, versions: { '1.2.3': {}, '1.9.0-msft-v1': {} } };
    stubFetch(t, { '/@m%2fkit': doc, '/@m%2fserver': { versions: { '3.0.0': {} } } });
    write('packages/kit/a.js', '1');
    commit('fix: a', { number: 1 });
    const releases = await planReleases(openRepo(root), { ...services(), newestPublished });
    assert.deepEqual(
      releases.map(({ name, to }) => [name, to]),
      [['kit', '1.2.4']],
    );
    writeReleases(openRepo(root), releases);
    assert.deepEqual(
      (await unpublishedPackages(openRepo(root), { newestPublished })).map(({ name }) => name),
      ['kit'],
    );
  });

  it('refuses a shallow clone, which would hide changes', async () => {
    write('packages/kit/a.js', '1');
    commit('fix: a', { number: 1 });
    const clone = path.join(root, 'shallow');
    git('clone', '-q', '--depth', '1', `file://${root}`, clone);
    await assert.rejects(planReleases(openRepo(clone), services()), /shallow clone/);
  });

  it('fails for a package that was never committed', async () => {
    manifest('extra', '0.1.0');
    await assert.rejects(plan(), /no commit sets the version of packages\/extra/);
  });

  it('uses a patch and the subject for a commit without a PR', async () => {
    write('packages/kit/a.js', '1');
    commit('feat: pushed directly');
    const [kit] = await plan();
    assert.deepEqual([kit.to, kit.text, kit.prs], ['1.2.4', '- feat: pushed directly', []]);
  });

  it('writes a commit message that lists versions and PRs', () => {
    const releases = [
      { name: 'kit', to: '1.3.0', prs: [1, 2] },
      { name: 'server', to: '3.0.1', prs: [2] },
    ];
    assert.equal(commitMessage(releases), 'chore(release): kit 1.3.0, server 3.0.1 [skip ci]\n\nIncludes #1, #2\n');
  });

  it('publishes only what is newer than npm', async () => {
    const names = async () => (await unpublishedPackages(openRepo(root), services())).map(({ name }) => name);
    assert.deepEqual(await names(), []);
    npm['@m/kit'] = '1.2.2';
    npm['@m/server'] = '3.0.1';
    assert.deepEqual(await names(), ['kit']);
    delete npm['@m/server'];
    assert.deepEqual(await names(), ['kit', 'server']);
  });

  describe('checkPr', () => {
    const good = { title: 'feat: a', body: '## Changelog\n\n- A', labels: [] };
    const check = (pr = good) => checkPr(openRepo(root), pr, 'master');

    beforeEach(() => git('checkout', '-q', '-b', 'pr'));

    it('asks nothing of a PR that touches no package', () => {
      write('docs/a.md', 'x');
      commit('docs');
      assert.deepEqual(check({ title: 'docs', body: null, labels: [] }), { errors: [], preview: [] });
    });

    it('passes and previews the next version', () => {
      write('packages/kit/a.js', '1');
      commit('a');
      assert.deepEqual(check(), { errors: [], preview: ['kit: 1.2.3 -> 1.3.0 (minor)'] });
    });

    it('rejects a hand-edited version and CHANGELOG entry', () => {
      manifest('kit', '1.3.0');
      write('packages/kit/CHANGELOG.md', '# Changelog\n\n## 1.3.0\n\n- A\n\n## 1.2.3\n\n- old\n');
      commit('a');
      const { errors } = check();
      assert.equal(errors.length, 2);
      assert.match(errors[0], /changes the version \(1\.2\.3 -> 1\.3\.0\)/);
      assert.match(errors[1], /adds an entry for 1\.3\.0/);
    });

    it('allows a fix to an old CHANGELOG entry', () => {
      write('packages/kit/CHANGELOG.md', '# Changelog\n\n## 1.2.3\n\n- older\n');
      commit('a');
      assert.deepEqual(check().errors, []);
    });

    it('rejects a missing changelog text, two labels and an unknown label', () => {
      write('packages/kit/a.js', '1');
      commit('a');
      assert.match(check({ ...good, body: null }).errors[0], /needs a '## Changelog' section/);
      assert.match(check({ ...good, labels: ['bump:minor', 'bump:major'] }).errors[0], /more than one bump label/);
      assert.match(check({ ...good, labels: ['bump:huge'] }).errors[0], /Unknown bump label bump:huge/);
    });

    it('rejects a breaking title without a label', () => {
      write('packages/kit/a.js', '1');
      commit('a');
      assert.match(check({ ...good, title: 'feat!: a' }).errors.join(), /bump:major/);
      assert.deepEqual(check({ ...good, title: 'feat!: a', labels: ['bump:major'] }).errors, []);
    });

    it('rejects a marker that would skip the release, in the title or a commit', () => {
      write('packages/kit/a.js', '1');
      commit('a');
      assert.match(check({ ...good, title: 'feat: a [skip ci]' }).errors.join(), /skip the release/);
      write('packages/kit/a.js', '2');
      commit('b [no ci]');
      assert.match(check().errors.join(), /skip the release/);
    });

    it('ignores versions released on master after the PR branched', () => {
      write('packages/kit/a.js', '1');
      commit('a');
      git('checkout', '-q', 'master');
      manifest('kit', '1.2.4');
      commit('release');
      git('checkout', '-q', 'pr');
      assert.deepEqual(check().errors, []);
    });

    it('accepts a new package with its first version', () => {
      manifest('extra', '0.1.0');
      commit('a');
      assert.deepEqual(check(), { errors: [], preview: ['extra: new package, published as 0.1.0'] });
    });
  });
});
