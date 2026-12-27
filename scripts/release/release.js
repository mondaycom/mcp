#!/usr/bin/env node
// Versions the packages under packages/ so that nobody edits a version by hand. See docs/version-bumping.md.
//
//   release.js check <base-ref>   On a PR: no hand-edited version, one bump label at most, a changelog text.
//   release.js plan               Print the versions the next release would create. Changes nothing.
//   release.js bump               Write those versions and CHANGELOG entries to the working tree.
//   release.js unpublished        Print the directory of each package whose version is newer than npm's.
//
// It runs in the job that holds the key for pushing to master, so it uses no dependencies on purpose.
'use strict';
const { execFileSync } = require('child_process');
const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');

const REPOSITORY = process.env.GITHUB_REPOSITORY || 'mondaycom/mcp';
const RELEASE_BRANCH = 'master';
const LEVELS = ['patch', 'minor', 'major'];
const LABEL_PREFIX = 'bump:';

// ---------------------------------------------------------------------------------------------------------
// Versions

const PLAIN_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

function parseVersion(version) {
  const match = PLAIN_VERSION.exec(version);
  if (!match) {
    throw new Error(`'${version}' is not a MAJOR.MINOR.PATCH version`);
  }
  return match.slice(1).map(Number);
}

/** Returns a negative, zero or positive number. */
function compareVersions(a, b) {
  const [pa, pb] = [parseVersion(a), parseVersion(b)];
  const i = pa.findIndex((part, index) => part !== pb[index]);
  return i === -1 ? 0 : pa[i] - pb[i];
}

function nextVersion(version, level) {
  const [major, minor, patch] = parseVersion(version);
  if (level === 'major') {
    return `${major + 1}.0.0`;
  }
  return level === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

const highestLevel = (levels) => LEVELS[Math.max(...levels.map((level) => LEVELS.indexOf(level)))];

// ---------------------------------------------------------------------------------------------------------
// What a pull request asks for

const bumpLabels = (labels) => labels.filter((label) => label.startsWith(LABEL_PREFIX));

const BREAKING_TITLE = /^\s*\w+(?:\([^)]*\))?!:/;

/**
 * A bump:* label decides. Without one, `feat:` is minor and the rest is patch. Only a label gives a major: adding one
 * takes write access, while a PR's author can edit the title until the release reads it.
 */
function levelOf({ title, labels }) {
  const labelled = bumpLabels(labels)
    .map((label) => label.slice(LABEL_PREFIX.length))
    .filter((level) => LEVELS.includes(level));
  if (labelled.length > 0) {
    return highestLevel(labelled);
  }
  return BREAKING_TITLE.test(title) || /^\s*feat(?:\([^)]*\))?:/i.test(title) ? 'minor' : 'patch';
}

/** Markdown without its HTML comments, as { text, code } lines. `open` tells that a comment or code block never ends. */
function readMarkdown(markdown) {
  const lines = [];
  let fence = null;
  let inComment = false;
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (fence) {
      lines.push({ text: line, code: true });
      const [, closing] = /^\s*(`{3,}|~{3,})\s*$/.exec(line) || [];
      if (closing && closing[0] === fence[0] && closing.length >= fence.length) {
        fence = null;
      }
      continue;
    }
    let text = '';
    let rest = line;
    while (rest) {
      if (inComment) {
        const end = rest.indexOf('-->');
        inComment = end === -1;
        rest = inComment ? '' : rest.slice(end + 3);
        continue;
      }
      // Inline code is matched first, because a comment can't start inside it.
      const match = /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|<!--/.exec(rest);
      const end = match ? match.index + match[0].length : rest.length;
      inComment = Boolean(match) && match[0] === '<!--';
      text += rest.slice(0, inComment ? match.index : end);
      rest = rest.slice(end);
    }
    const [, backticks, tildes] = /^\s*(?:(?:[-*+]|\d+[.)])\s+)*(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(text) || [];
    fence = backticks || tildes || null;
    lines.push({ text, code: Boolean(fence) });
  }
  return { lines, open: Boolean(fence) || inComment };
}

/**
 * The text under `## Changelog` in a PR description. It is '' when that is missing or empty, and when it has an
 * unclosed comment or code block, which would swallow the older entries of CHANGELOG.md.
 */
function changelogSection(body) {
  const { lines, open } = readMarkdown(body || '');
  const start = lines.findIndex(({ text, code }) => !code && /^ {0,3}##\s+changelog[\s#]*$/i.test(text));
  if (start === -1) {
    return '';
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(({ text, code }) => !code && (/^ {0,3}#{1,2}\s/.test(text) || /^---+\s*$/.test(text)));
  // With a later heading found, whatever is open started after this section.
  if (open && end === -1) {
    return '';
  }
  const section = rest
    .slice(0, end === -1 ? rest.length : end)
    .map(({ text }) => text.trimEnd())
    .filter((line) => !/^(🤖 Generated with|Co-Authored-By:)/i.test(line))
    .join('\n')
    .trim();
  return readMarkdown(section).open ? '' : section;
}

const entryOf = (pr) => changelogSection(pr.body) || `- ${pr.title.trim().replaceAll('<!--', '&lt;!--')}`;

/** Puts a `## version` entry above the newest one. */
function addChangelogEntry(changelog, version, text) {
  const entry = `## ${version}\n\n${text}\n`;
  const firstEntry = changelog.search(/^## /m);
  if (firstEntry === -1) {
    return `${changelog.trimEnd() || '# Changelog'}\n\n${entry}`;
  }
  return `${changelog.slice(0, firstEntry)}${entry}\n${changelog.slice(firstEntry)}`;
}

const changelogVersions = (changelog) => [...changelog.matchAll(/^## (\d+\.\d+\.\d+)\s*$/gm)].map((match) => match[1]);

// ---------------------------------------------------------------------------------------------------------
// The repository

function openRepo(root) {
  const git = (...args) =>
    execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const lines = (output) => output.split('\n').filter(Boolean);

  /** A file's content at a commit, or '' when it isn't there. */
  const show = (ref, file) =>
    lines(git('ls-tree', '--name-only', ref, '--', file)).length ? git('show', `${ref}:${file}`) : '';
  /** A package's version at a commit: undefined before the package exists, null when package.json is broken there. */
  const versionAt = (ref, dir) => {
    const manifest = show(ref, `${dir}/package.json`);
    try {
      return manifest ? JSON.parse(manifest).version : undefined;
    } catch {
      return null;
    }
  };

  return {
    root,
    git,
    show,
    versionAt,

    packages() {
      return fs
        .readdirSync(path.join(root, 'packages'))
        .sort()
        .map((name) => ({ name, dir: `packages/${name}` }))
        .filter(({ dir }) => fs.existsSync(path.join(root, dir, 'package.json')))
        .map((pkg) => ({
          ...pkg,
          manifest: JSON.parse(fs.readFileSync(path.join(root, pkg.dir, 'package.json'), 'utf8')),
        }))
        .filter(({ manifest }) => !manifest.private)
        .map(({ manifest, ...pkg }) => ({ ...pkg, npmName: manifest.name, version: manifest.version }));
    },

    /** The commits that touched a package since the commit that set its current version, oldest first. */
    unreleasedCommits(dir) {
      // The oldest commit of a shallow clone looks like the one that added the package, which would hide changes.
      if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
        throw new Error('this is a shallow clone; the release needs the full history');
      }
      const touching = (file) => lines(git('log', '--first-parent', '--format=%H', 'HEAD', '--', file));
      const parentOf = (sha) => git('rev-list', '--parents', '-n', '1', sha).trim().split(' ')[1];
      const current = versionAt('HEAD', dir);
      // Only a commit that raised the version is a release. One that sets a hand-edited version back is not.
      const released = touching(`${dir}/package.json`).find((sha) => {
        if (versionAt(sha, dir) !== current) {
          return false;
        }
        const parent = parentOf(sha);
        const before = parent && versionAt(parent, dir);
        return before === undefined || (before !== null && compareVersions(current, before) > 0);
      });
      if (!released) {
        throw new Error(`no commit sets the version of ${dir}`);
      }
      return lines(git('log', '--first-parent', '--reverse', '--format=%H %s', `${released}..HEAD`, '--', dir)).map(
        (line) => ({ sha: line.slice(0, 40), subject: line.slice(41) }),
      );
    },

    commitMessages: (from) => git('log', '--format=%B', `${from}..HEAD`),
    changedFiles: (from, dir) => lines(git('diff', '--name-only', from, 'HEAD', '--', dir)),
  };
}

// ---------------------------------------------------------------------------------------------------------
// GitHub and npm

async function getJson(url, headers = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`GET ${url} answered ${response.status}`);
  }
  return response.json();
}

/**
 * The highest MAJOR.MINOR.PATCH version on npm, or null when there is none. The `latest` tag is not used: it can point
 * at a Microsoft build published without `--tag`, or at an older version after a rollback.
 */
async function newestPublished(npmName) {
  const doc = await getJson(`https://registry.npmjs.org/${npmName.replace('/', '%2f')}`, {
    'cache-control': 'no-cache',
  });
  const versions = Object.keys((doc && doc.versions) || {}).filter((version) => PLAIN_VERSION.test(version));
  return versions.sort(compareVersions).pop() || null;
}

/** The merged PR a commit on master came from, or null for a direct push. */
async function mergedPr({ sha, subject }) {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const get = (route) =>
    getJson(`https://api.github.com/repos/${REPOSITORY}/${route}`, {
      accept: 'application/vnd.github+json',
      ...(token && { authorization: `Bearer ${token}` }),
    });
  const isMerged = (pr) =>
    pr && pr.merged_at && pr.base.ref === RELEASE_BRANCH && pr.base.repo.full_name === REPOSITORY;

  const [, number] = /\(#(\d+)\)$/.exec(subject) || [];
  let pr = null;
  // GitHub can take a moment to link a new merge commit to its PR.
  for (let attempt = 1; !pr && attempt <= 3; attempt++) {
    if (attempt > 1) {
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
    const candidates = ((await get(`commits/${sha}/pulls`)) || []).filter(isMerged);
    pr = candidates.find((candidate) => candidate.merge_commit_sha === sha) || candidates[0] || null;
    if (!pr && number) {
      // A squash title names the PR.
      const named = await get(`pulls/${number}`);
      pr = isMerged(named) ? named : null;
    }
  }
  return pr && { number: pr.number, title: pr.title, body: pr.body, labels: pr.labels.map((label) => label.name) };
}

// ---------------------------------------------------------------------------------------------------------
// Commands

/** One entry per package that changed since its last version: { name, dir, from, to, level, prs, text }. */
async function planReleases(repo, services = { newestPublished, mergedPr }) {
  const releases = [];
  for (const pkg of repo.packages()) {
    const changes = new Map();
    for (const commit of repo.unreleasedCommits(pkg.dir)) {
      const pr = (await services.mergedPr(commit)) || { title: commit.subject, body: '', labels: [], level: 'patch' };
      changes.set(pr.number || commit.sha, pr);
    }
    if (changes.size === 0) {
      continue;
    }
    const prs = [...changes.values()];
    const level = highestLevel(prs.map((pr) => pr.level || levelOf(pr)));
    const newest = await services.newestPublished(pkg.npmName);
    const base = newest && compareVersions(newest, pkg.version) > 0 ? newest : pkg.version;
    releases.push({
      name: pkg.name,
      dir: pkg.dir,
      from: pkg.version,
      to: nextVersion(base, level),
      level,
      prs: prs.map((pr) => pr.number).filter(Boolean),
      text: prs.map(entryOf).join('\n\n'),
    });
  }
  return releases;
}

function writeReleases(repo, releases) {
  for (const { dir, from, to, text } of releases) {
    const manifest = path.join(repo.root, dir, 'package.json');
    const before = fs.readFileSync(manifest, 'utf8');
    // Replacing only the version keeps the rest of the file as its authors formatted it.
    const after = before.replace(`"version": "${from}"`, () => `"version": "${to}"`);
    if (JSON.parse(after).version !== to) {
      throw new Error(`could not set the version in ${dir}/package.json`);
    }
    fs.writeFileSync(manifest, after);

    const changelog = path.join(repo.root, dir, 'CHANGELOG.md');
    const entries = fs.existsSync(changelog) ? fs.readFileSync(changelog, 'utf8') : '';
    fs.writeFileSync(changelog, addChangelogEntry(entries, to, text));
  }
}

function commitMessage(releases) {
  const title = `chore(release): ${releases.map(({ name, to }) => `${name} ${to}`).join(', ')} [skip ci]`;
  const prs = [...new Set(releases.flatMap((release) => release.prs))];
  return prs.length ? `${title}\n\nIncludes ${prs.map((number) => `#${number}`).join(', ')}\n` : `${title}\n`;
}

/** Packages whose version is newer than npm's. Never an older one, so a re-run can't move `latest` back. */
async function unpublishedPackages(repo, services = { newestPublished }) {
  const unpublished = [];
  for (const pkg of repo.packages()) {
    const newest = await services.newestPublished(pkg.npmName);
    if (!newest || compareVersions(pkg.version, newest) > 0) {
      unpublished.push(pkg);
    }
  }
  return unpublished;
}

/** Returns { errors, preview } for a PR; both are empty when it touches no package. */
function checkPr(repo, pr, baseRef) {
  const base = repo.git('merge-base', baseRef, 'HEAD').trim();
  const errors = [];
  const preview = [];
  for (const { name, dir, version } of repo.packages()) {
    if (repo.changedFiles(base, dir).length === 0) {
      continue;
    }
    const baseVersion = repo.versionAt(base, dir);
    if (!baseVersion) {
      preview.push(`${name}: new package, published as ${version}`);
      continue;
    }
    if (version !== baseVersion) {
      errors.push(
        `${dir}/package.json changes the version (${baseVersion} -> ${version}). Set it back: merging bumps it.`,
      );
    }
    const known = changelogVersions(repo.show(base, `${dir}/CHANGELOG.md`));
    const added = changelogVersions(repo.show('HEAD', `${dir}/CHANGELOG.md`)).filter((entry) => !known.includes(entry));
    if (added.length > 0) {
      errors.push(
        `${dir}/CHANGELOG.md adds an entry for ${added.join(', ')}. Move its text to '## Changelog' in the PR description.`,
      );
    }
    preview.push(`${name}: ${baseVersion} -> ${nextVersion(baseVersion, levelOf(pr))} (${levelOf(pr)})`);
  }
  if (preview.length === 0) {
    return { errors, preview };
  }
  const labels = bumpLabels(pr.labels);
  if (labels.length > 1) {
    errors.push(`The PR has more than one bump label (${labels.join(', ')}). Keep one.`);
  }
  const unknown = labels.filter((label) => !LEVELS.includes(label.slice(LABEL_PREFIX.length)));
  if (unknown.length > 0) {
    errors.push(`Unknown bump label ${unknown.join(', ')}. Use bump:major, bump:minor or bump:patch.`);
  }
  if (labels.length === 0 && BREAKING_TITLE.test(pr.title)) {
    errors.push(`The title marks a breaking change. Add the bump:major label, or drop the '!'.`);
  }
  // Merging copies these messages into the squash commit, and GitHub would then skip the release without a word.
  const skip = /\[(?:skip ci|ci skip|no ci|skip actions|actions skip)\]|^skip-checks:\s*true/im.exec(
    `${pr.title}\n${repo.commitMessages(base)}`,
  );
  if (skip) {
    errors.push(`The title or a commit message has '${skip[0]}', which would skip the release. Reword it.`);
  }
  if (!changelogSection(pr.body)) {
    errors.push(
      `The PR description needs a '## Changelog' section saying what changes for the package's users, with every comment and code block closed.`,
    );
  }
  return { errors, preview };
}

function report(markdown) {
  // The text comes from PRs, and the runner would obey a line such as `::add-mask::` in it.
  const token = randomUUID();
  console.log(process.env.GITHUB_ACTIONS ? `::stop-commands::${token}\n${markdown}\n::${token}::` : markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  }
}

async function main([command, argument]) {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const repo = openRepo(root);

  if (command === 'check' && argument) {
    // Read from the event file, never from the command line: the title and description are anyone's text.
    const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).pull_request;
    const pr = { title: event.title, body: event.body, labels: event.labels.map((label) => label.name) };
    const { errors, preview } = checkPr(repo, pr, argument);
    if (preview.length === 0) {
      report('No package changes, so merging this releases nothing.');
      return 0;
    }
    if (errors.length > 0) {
      report(
        [
          'The release check failed:',
          '',
          ...errors.map((error) => `- ${error}`),
          '',
          'See docs/version-bumping.md.',
        ].join('\n'),
      );
      return 1;
    }
    report(
      [
        'Merging this releases (if nothing else is released first):',
        '',
        ...preview.map((line) => `- ${line}`),
        '',
        'CHANGELOG entry:',
        '',
        changelogSection(pr.body),
      ].join('\n'),
    );
    return 0;
  }

  if (command === 'plan' || command === 'bump') {
    const releases = await planReleases(repo);
    if (releases.length === 0) {
      report('No package changed since its last version.');
      return 0;
    }
    report(
      releases
        .map(({ name, from, to, level, text }) => `# ${name} ${from} -> ${to} (${level})\n\n${text}`)
        .join('\n\n'),
    );
    if (command === 'bump') {
      writeReleases(repo, releases);
      if (process.env.COMMIT_MESSAGE_FILE) {
        fs.writeFileSync(process.env.COMMIT_MESSAGE_FILE, commitMessage(releases));
      }
    }
    return 0;
  }

  if (command === 'unpublished') {
    for (const { dir } of await unpublishedPackages(repo)) {
      console.log(dir);
    }
    return 0;
  }

  console.error('usage: release.js check <base-ref> | plan | bump | unpublished');
  return 2;
}

module.exports = {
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
};

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`error  ${error.message}`);
      process.exitCode = 1;
    },
  );
}
