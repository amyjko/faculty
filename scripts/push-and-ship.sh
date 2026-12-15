#!/bin/sh
# Push main to GitHub, then build and publish to UW. Run by the "Push and ship" VS Code
# task (Cmd+Shift+B). Needs campus or Husky OnNet, and prompts for MFA during the sync.
set -e
cd "$(dirname "$0")/.."

branch=$(git rev-parse --abbrev-ref HEAD)
if [ "$branch" != "main" ]; then
    echo "On branch '$branch', not main. Nothing was pushed or published."
    exit 1
fi

# Shipping publishes the working folder, so it has to match what's on GitHub.
if [ -n "$(git status --porcelain)" ]; then
    echo "Commit or stash these changes first. Nothing was pushed or published."
    git status --short
    exit 1
fi

git push origin main
npm run ship
echo "Pushed and published."
