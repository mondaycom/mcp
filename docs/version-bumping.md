# Versions and releases

Nobody edits a version by hand. When a PR that changes something under `packages/` is merged, a workflow bumps the version of each package it changed, writes the CHANGELOG entry, commits both to `master` and publishes to npm.

## What a PR needs

1. **A `## Changelog` section in the description**, written for the package's users. It is copied into `CHANGELOG.md`. `###` headings and code blocks are fine. The section ends at the next `#` or `##` heading or at a `---` line, and **anything after that is left out**, so don't put a `---` inside it. HTML comments and lines that start with `🤖 Generated with` or `Co-Authored-By:` are left out too. The check's summary shows the exact text that will be copied.
2. **The right level.** The title decides, and a label overrides it:

| Level | Title                       | Label        |
| ----- | --------------------------- | ------------ |
| major | needs the label             | `bump:major` |
| minor | `feat: …`, `feat(scope): …` | `bump:minor` |
| patch | anything else               | `bump:patch` |

A title such as `feat!: …` fails the check until the PR has a bump label. Only people with write access can add labels, so nobody can turn a release into a major by editing a title after approval.

Leave `version` in `package.json` alone, and don't add a version entry to `CHANGELOG.md`. Fixing an old entry is allowed, but it counts as a change to the package like any other: the PR needs a `## Changelog` section, and merging it publishes a new version.

The required check **Package changes bump agent-toolkit** runs on PRs to `master` and covers every package, despite its name. It fails when one of these is missing or done by hand, and otherwise shows the next version in its summary. It runs again when you edit the title, description or labels. Don't use "Re-run" after such an edit: a re-run reads the old description. On a PR from a fork, the new run can wait for a maintainer to approve it.

The check also rejects `[skip ci]` and its variants in the title and commit messages, because merging would copy them into the commit on `master` and skip the release. Update a branch with a normal merge or a rebase: `git merge --squash` would copy the bot's own `[skip ci]` message into it.

A PR that changes nothing under `packages/` needs none of this and releases nothing.

## What happens on merge

`.github/workflows/npm_publish.yml` runs two jobs:

1. **Bump versions** finds what changed in each package since the commit that set its current version, looks up the PRs, and pushes one commit such as `chore(release): agent-toolkit 5.82.0 [skip ci]`.
2. **Publish to npm** builds that commit and publishes each package whose version is newer than on npm.

Good to know:

- Each package has its own version. One PR's level and changelog text apply to every package it changes.
- Merges that land while a release is running go out together in the next one: one version, the highest level, all their changelog texts.
- An `agent-toolkit` release doesn't release `monday-api-mcp`, which accepts any `agent-toolkit` version.
- Every file in a package counts, including tests and docs.
- Moving a package to another folder counts as a release, so don't merge a move while the package has unreleased changes.
- The title, labels and description are read when the release runs, not when the PR is approved. An edit after the approval still counts, so look at them again before merging. So can one right after the merge, until the release has read it.
- npm's provenance names the commit that started the workflow. The published code is the bot commit after it.
- Publish the first version of a new package by hand and set up its trusted publishing on npm before merging it. npm can't trust a workflow for a package that doesn't exist yet.

## Microsoft builds

Versions such as `5.73.0-msft-v5` are published from their own branch, not from `master`, under npm's `msft` tag, so `latest` doesn't move. Here the version is edited by hand:

1. If the branch was cut before `npm_publish.yml` had a **Publish Microsoft build** job, copy that file from `master` first. A tag runs the workflow file of its own commit, and older copies can fail or move `latest`.
2. On the branch, set `version` in `packages/agent-toolkit/package.json`, for example `5.90.0-msft-v6`.
3. Push a tag with that version: `v5.90.0-msft-v6`. `npm_publish.yml` publishes it, and fails if the tag and the version differ.

## When a release fails

- **Bump versions failed:** nothing was published and no version was used. Fix the cause and re-run it, or merge the next PR, which includes the change. If it could not push to `master`, check the deploy key and the protection of `master` (see [Setup](#setup)).
- **Publish to npm failed:** the version is on `master` but not on npm. Run the workflow by hand, or re-run the failed job when no newer run is waiting (a re-run can replace it). If another merge comes first, its version contains both changes and the skipped version stays in the CHANGELOG only.
- **`latest` on npm points at a Microsoft build:** a tag from a branch with an old `npm_publish.yml` can do this. Releases keep working, because they compare with the highest version that is not a Microsoft build, and the next one moves `latest` back. To fix it sooner, a package owner runs `npm dist-tag add @mondaydotcomorg/agent-toolkit@<version> latest`.

Running it again is always safe: it never bumps twice for one change and never publishes a version older than npm's.

To run it by hand: Actions → **Publish Package to NPM** → Run workflow. Choose **dry_run** to only see what would be released and to test the push key. Locally, `GH_TOKEN=$(gh auth token) node scripts/release/release.js plan` prints the same, for commits that are already on GitHub.

## Setup

- `RELEASE_KEY`, a secret in the `release` environment, is the private half of a deploy key with write access. The bump commit is pushed with it.
- The `release` environment must allow only the `master` branch. If it also allows tags, anyone with write access can push a tag whose workflow reads `RELEASE_KEY`, without a review. For the same reason, keep this key, and any other credential that can push to this repository, out of `prod` and the repository secrets.
- The `prod` environment allows `master` and version tags. Microsoft builds need the tags.
- `master` requires PRs. A deploy key with write access counts as an admin, and admins are exempt as long as "Do not allow bypassing the above settings" is off. If that is turned on, or the protection moves to a ruleset, add deploy keys as a bypass actor or releases stop.
- npm trusts this repository through `npm_publish.yml` and the `prod` environment. Renaming either breaks publishing.

To rename the required check without blocking PRs: add a job with the new name, wait until open PRs have run it, require the new name in branch protection, stop requiring the old one, then delete the old job.
