# 0010. CI/CD: PR checks, previews, releases on approval, no staging

- Date: 2026-12-02
- Status: Accepted, amended 2026-12-22, 2026-12-24 and twice on 2026-12-25 (see the amendments)

## Context
There is one developer, and the project needs feature branches, checks on every PR, and separate preview and
production environments.

## Decision
- GitHub Actions runs checks on every PR: lint, type check, tests, a few end-to-end tests and a secret scan. One
  aggregate check, `ci-pass`, is the only required check.
- Each PR gets a preview deployment with its own throwaway database.
- Merging to `main` deploys to production.
- There is no staging environment.

## Consequences
- Checks are added step by step: the secret scan in M0, install and build in M1, tests in M2. Deployments arrive in M5.
- Preview resources must be removed when a PR closes.
- Every merge deploys, so production deploys must always be safe: database changes compatible with the previous
  version, and a health check.

## Amendment (2026-12-22): production is released on approval
Decided by the user when planning M5 (epic #29). It replaces "Merging to `main` deploys to production", which together
with [0011](0011-agent-autonomy.md) would have let Claude ship to production alone.

- `main` stays the only long-lived branch. Merging to it does not deploy to production.
- A release workflow deploys a commit of `main` to production, and only after the user approves it.
- PR checks, previews and the lack of a staging environment stay as decided above.
- Agents never start or approve a release. They act through the user's GitHub login, so GitHub can't tell them apart:
  the approval prevents accidents, and the guard hook is to block the commands (built with the workflow in M5).

Consequences: production can lag behind `main` until the user releases. Every release must still be safe, as above, and
may carry several merges at once.

## Amendment (2026-12-24): as built in M5
- **CI stores the image** that it tested for each commit of `main`, once `ci-pass` succeeds.
- **A release** (`release.yml`) starts that image without visitors, tests it with reads only, and then switches them to it.
  If something fails after that, they go back to the version before. The user has tried a release and a way back.
- **Going back** is a release of the earlier commit. It needs the image, which is kept for 30 days, and the newest 10 for
  longer ([#327](https://github.com/Sebsterio/protocool/issues/327)).
- **No deploy while a `security` issue is open,** previews included, except to fix that issue. The workflows don't check
  this. The user does before approving a release, and an agent does before opening, reopening or pushing to a pull
  request that gets a preview.
- **A preview** (`preview.yml`) is a tagged revision with a database of its own. Docs-only pull requests and forks get
  none. `ci-pass` doesn't wait for it, so a broken preview never blocks a merge.
  *Changed 2026-12-25:* it does wait, through the `lighthouse` job ([ADR 0031](0031-performance-no-ssr.md)).

## Amendment (2026-12-25): versions
The user asked for versioned releases, shown in the app ([A-31](../spec/general.md)).

- **The number belongs to the commit,** not to the release: CI builds the image, with the version in it, before anyone
  decides to release it. So released numbers can skip.
- **The user picks the first two numbers,** in the root `package.json`. The last one counts the merges since that was
  changed (`scripts/version.sh`). It starts at 0.9.0, and the launch is 1.0.0.
- **Going back** to an earlier release shows its old number again.
- **Every release offers the update** ([A-17](../spec/general.md)), also one that changes only the server, because the
  number is part of the client's files.
- **A release tags its commit,** such as `v0.9.14`, in a job of its own, the only one that may write to the repository.
- Not chosen: numbers set by hand, which need a pull request before each release, and dates, which say nothing about the
  size of a change and need a suffix when there are several merges a day.
