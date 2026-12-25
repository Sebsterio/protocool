#!/usr/bin/env bash
# Prints the version of a commit of `main`, such as 0.9.14 (ADR 0010). The user picks the first two numbers, in the root
# package.json. The last one counts the merges since the version there was last changed, so each commit has its own.
# Needs the full git history.
#
# Usage: bash scripts/version.sh [commit]
set -euo pipefail

commit=$(git rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
[ "$(git rev-parse --is-shallow-repository)" = false ] || { echo "version.sh needs the full history" >&2; exit 1; }

version=$(git show "$commit:package.json" | node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).version')
[[ $version =~ ^([0-9]+\.[0-9]+)\.0$ ]] || { echo "The version in package.json must end in .0: $version" >&2; exit 1; }

# One tab: the top level's version, not one nested deeper
changed=$(git log -1 --first-parent --format=%H -G$'^\t"version": ' "$commit" -- package.json)
echo "${BASH_REMATCH[1]}.$(git rev-list --count --first-parent "$changed..$commit")"
