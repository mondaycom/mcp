#!/usr/bin/env bash
# Commits the versions of `release.js bump` to master and pushes them with the release deploy key.
# Writes the commit to publish to $GITHUB_OUTPUT. Run by .github/workflows/npm_publish.yml.
#
# Env: GH_TOKEN, RELEASE_KEY, DRY_RUN (true: show the versions and test the key, push nothing).
set -euo pipefail

BRANCH=master
PUSH_URL="${PUSH_URL:-git@github.com:${GITHUB_REPOSITORY}.git}"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

if [ -z "${RELEASE_KEY:-}" ]; then
  echo "::error::The release environment has no RELEASE_KEY secret"
  exit 1
fi
(umask 077 && printf '%s\n' "$RELEASE_KEY" | tr -d '\r' >"$WORK/key")
unset RELEASE_KEY
# GitHub's published host key: https://api.github.com/meta
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' >"$WORK/known_hosts"
export GIT_SSH_COMMAND="ssh -i '$WORK/key' -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$WORK/known_hosts'"
export COMMIT_MESSAGE_FILE="$WORK/message"

git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'

if [ "${DRY_RUN:-false}" = true ]; then
  node scripts/release/release.js plan
  git push --dry-run "$PUSH_URL" "HEAD:refs/heads/$BRANCH"
  echo "The key can authenticate. Only a real push shows whether branch protection lets it through."
  exit 0
fi

# Another merge can reach master between the fetch and the push. Then start over from the new master.
for ATTEMPT in 1 2 3; do
  git fetch --quiet origin "$BRANCH"
  git reset --quiet --hard "origin/$BRANCH"
  node scripts/release/release.js bump
  git add packages
  if git diff --cached --quiet; then
    break
  fi
  git commit --quiet --file "$COMMIT_MESSAGE_FILE"
  if git push "$PUSH_URL" "HEAD:refs/heads/$BRANCH"; then
    break
  fi
  if [ "$ATTEMPT" = 3 ]; then
    echo "::error::Could not push the new versions to $BRANCH. Nothing was published. See docs/version-bumping.md."
    exit 1
  fi
done

echo "sha=$(git rev-parse HEAD)" >>"$GITHUB_OUTPUT"
