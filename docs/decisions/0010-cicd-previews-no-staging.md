# 0010. CI/CD: PR checks, previews, auto-deploy, no staging

- Date: 2026-12-02
- Status: Accepted, amended 2026-12-22 (see Amendment)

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
