# 0011. Agent autonomy and the low-risk merge policy

- Date: 2026-12-02
- Status: Accepted, amended 2026-12-11, 2026-12-13, 2026-12-22, 2026-12-24 and 2026-12-25 (see the amendments)

## Context
The user wants to learn long-running agent work while keeping control of risky changes. Agents act through the user's
GitHub account, so GitHub cannot tell a merge by an agent from a merge by the user.

## Decision
Claude may do these without asking:
- create branches and worktrees, commit, push feature branches and open PRs;
- run project installs, builds and tests;
- start subagents.

Claude may merge a PR itself only when every check is green and the PR touches nothing but docs, test files, or
version bumps of existing devDependencies. The user reviews and merges everything else.

Merges stay behind a permission prompt until a hook enforces this policy.

## Consequences
- An agent can never change the guardrail files without the user's review: `.github/**`, `.claude/**`, `CLAUDE.md`
  and the rulesets.
- M0 adds a hook that blocks pushes to `main` and force-pushes.
- A later milestone can add a hook that checks which paths a PR changes before merging, which would allow low-risk
  merges with no one watching.
- Claude still asks before spending money, creating accounts, adding new tools or rewriting history.

## Amendment (2026-12-11): the path-based merge rule
Decided in the workflow overhaul ([REQUIREMENTS.md](../workflow-audit/REQUIREMENTS.md) D1, D7). It replaces the
docs-and-tests merge rule above and retires the milestone runs of [0030](0030-milestone-runs.md).

- Claude may squash-merge any PR into `main` that has a green `ci-pass` and a reviewer "approve", unless it touches
  `.claude/**`, `.github/**`, any `CLAUDE.md`, `docs/spec/**` or `docs/decisions/**`. The user merges those, and any
  PR into another branch.
- A new dependency still needs approval before it is installed, unless an approved plan names it.
- One local hook, `.claude/hooks/guard.mjs`, checks the merge (squash, `--match-head-commit`, `ci-pass`, the paths),
  blocks pushes to `main` and force pushes, blocks repo-admin, ruleset and secret commands, and blocks shell commands
  that read, print or change a `.env` file. It catches accidents; it is not enforcement. The `main` ruleset and the
  user's review are. It also leaves the agent and secret-scan config (`.mcp.json`, the gitleaks
  files) and `.env` files to the user.
- The guard can't see the reviewer's verdict: that condition rests on Claude's procedure, not on the hook.
- Claude adds the `manual merge` label to an open PR when it determines it cannot merge the PR, decides to leave the
  merge to the user, or attempts the merge and fails. The handoff includes the PR link and the reason.

## Amendment (2026-12-13): the files Codex and other agents read
With Codex delegation ([0035](0035-codex-delegation.md)), the user also merges any PR that touches `.codex/**`,
`.agents/**` or any `AGENTS.md`, and the agent and secret-scan config.

## Amendment (2026-12-22): merging is not releasing
The user confirmed the path-based merge rule above for M5 onwards. A merge no longer reaches production: releases need
the user's approval ([0010](0010-cicd-previews-no-staging.md), amended the same day), and Claude never starts or
approves one.

## Amendment (2026-12-24): the guard covers releases
The guard hook now blocks starting a release, rerunning one and approving one. It doesn't see the browser, so the rule is
in `CLAUDE.md` too. The real gate is the `production` environment on GitHub: it needs the user's approval, only `main` can
use it, and administrators can't bypass it.

## Amendment (2026-12-25): the two Google Cloud scripts
The user also merges any PR that touches `scripts/setup-gcp.sh` or `scripts/restore-test.sh`. The user runs both in Cloud
Shell with full rights on both projects, so a person has to have seen each change. The guard checks these paths too.
