#!/usr/bin/env bash
set -euo pipefail
# Publish this source package into an existing private repository safely.
# Usage: ./scripts/publish-after-repo-created.sh https://github.com/OWNER/REPO.git
if [[ $# -ne 1 ]]; then
  echo 'Usage: scripts/publish-after-repo-created.sh https://github.com/OWNER/REPO.git' >&2
  exit 2
fi
if [[ ! -f diploma-quest-v3/package.json || ! -d diploma-quest-android ]]; then
  echo 'Run from the root of the extracted project.' >&2
  exit 2
fi
REMOTE="$1"
if [[ ! -d .git ]]; then
  git init
  git remote add origin "$REMOTE"
  git fetch origin
  DEFAULT_BRANCH="$(git remote show origin | sed -n 's/.*HEAD branch: //p')"
  if [[ -z "$DEFAULT_BRANCH" || "$DEFAULT_BRANCH" == '(unknown)' ]]; then DEFAULT_BRANCH=master; fi
  git checkout -b "$DEFAULT_BRANCH" "origin/$DEFAULT_BRANCH"
else
  git remote get-url origin >/dev/null || git remote add origin "$REMOTE"
  git fetch origin
  DEFAULT_BRANCH="$(git branch --show-current)"
fi
# Track only intended sources; .gitignore prevents local student evidence and credentials.
git add README.md .gitignore .github scripts diploma-quest-android diploma-quest-ios diploma-quest-v3 deployment
if ! git diff --cached --quiet; then
  git commit -m 'Add Diploma Quest Android-first application and release checks'
  git push -u origin "$DEFAULT_BRANCH"
else
  echo 'Nothing new to commit.'
fi
