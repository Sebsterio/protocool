# Workflow overhaul: requirements

Settled in an interview on 2026-12-11. These requirements decide what [PLAN.md](PLAN.md) does. The two source audits
(a Codex workflow audit and a `/doctor prompt-audit` run, 2026-12-10) were deleted once validated. Their findings and
verdicts survive in PLAN.md's appendix. A confirmed finding means the problem is real, not that the audit's fix is the
one to adopt.

## Goals (the yardstick for every change)

1. **Less complexity:** fewer files, rules, hooks and moving parts, in the repo and in `~/.claude`.
2. **Less maintenance:** fewer things kept in sync, whether by hand or by the agent (which sometimes forgets).
3. **More convenience in long tasks:** fewer interruptions, easy resume, a clear view of progress.
4. **Token and context efficiency:** a smaller startup context and less re-reading.

Worst pains today: run setup and teardown (installer, marker, tracking issue, applying diffs Claude posts), and hooks
blocking valid work.

## Constraints (unchanged)

- No direct pushes to `main`. Work goes through PRs, squash-merged, with `ci-pass` the only required check.
- Ask before spending money, creating accounts or hosted resources, or rewriting git history. Never read `.env` values.
- Nothing in the repo writes to `~/.claude`. A change there needs the user's approval each time.

## Decisions

| Topic | Decision |
| --- | --- |
| Autonomy (D7) | Claude merges any PR that has a green `ci-pass` and a reviewer "approve", except PRs touching `.claude/**`, `.github/**`, any `CLAUDE.md`, `docs/spec/**` or `docs/decisions/**`; the user merges those. A new dependency still needs approval before it is installed, unless an approved plan names it. |
| Identity (D1) | Keep the user's GitHub login: no second account or GitHub App. Keep a light local guard: `guard-push`, plus a slimmed `guard-merge` that enforces the path list above and blocks admin, ruleset and secret commands. It catches accidents; it is not enforcement, and that is accepted for a solo project. |
| Blockers (D8) | For reversible questions (spec gaps, design choices), Claude makes a provisional choice, flags it on the task issue and in the PR, and continues. It stops only for money, secrets, data loss, new permissions or accounts, and irreversible actions. No label and no ADR for provisional choices. |
| Notifications | A push notification when a long task is blocked or done, plus the existing sound hooks in user settings. |
| Progress and resume | One GitHub issue per long task holds the plan as a checklist and a handoff comment at each pause. Resume with "continue #N". |
| GitHub settings (D2, D4) | Bind `ci-pass` to GitHub Actions. Make the default workflow token read-only and turn off PR approval by Actions. Delete the `run/**` ruleset once runs are retired. Don't require branches to be up to date; revisit if `main` breaks after a merge. |
| Release (D3) | **Decided 2026-12-22: releases need the user's approval ([ADR 0010](../decisions/0010-cicd-previews-no-staging.md), amended).** First deferred to M5. The conflict is recorded: ADR 0010's deploy-on-merge, combined with autonomous merges, would let Claude ship to production. The user is weighing two environments and branches: `main` plus a development branch, or `main` as development plus a production branch. Note for M5: keeping `main` as the development branch and adding a manual promotion step (a protected production branch, or a deploy workflow the user starts) changes the least existing tooling. |
| Cleanup (D5) | Delete the worktree `../wo-m4a-162` and its `~/.claude/projects/` transcripts; `~/.claude/settings.json.bak-m4` and `settings.json.bak-run`; the old plans in `~/.claude/plans` (keeping any active one); and `.github/rulesets/m4.json`. **Deferred to a release:** the remote branches `m4`, `run/m4a` and `test/ci-canary`, which don't affect agent work. |
| Multi-step shape (D6) | **One PR per step into `main`** (user, 2026-12-12, with the M4c plan on #211). A plan can still name another shape when a task needs one. First deferred in favour of a later choice between this and a task branch with a final PR. |
| Context features (D9) | The Artifact tool and claude.ai connectors stay off. Agents may suggest enabling them, or an external skill or tool, case by case with the reason and the cost, but never enable them themselves. |
| Docs (D10) | STATUS.md becomes a pointer that changes only once per milestone: the milestone, its epic, and a link to a `needs-decision` issue label. LOG.md and ROADMAP-ARCHIVE.md are frozen as searchable history; a closed milestone's detail lives in its closed epic. CLAUDE.md is trimmed: the run and knowledge-filing text goes, and rarely needed detail moves to path-scoped rules. |
| Subagents | Keep reviewer, test-writer and migrator, which are in regular use (in 32, 15 and 6 PRs). Fold scout into explorer: the two overlap and are rarely used. Delete the "Rules" block copied into every agent, because subagents load CLAUDE.md anyway. The number of agent files barely matters for tokens (all five cost 222 startup tokens, and a body loads only when its agent runs). The gains are less upkeep and less overlap. Deleting a file for a recurring role would only move its instructions into every spawning prompt. |
| Prompt audit | Claude runs `claude -p "/doctor prompt-audit"` itself after substantial instruction or config changes. Running it at every milestone is no longer required. |

## Non-goals (considered, not doing)

- A second GitHub account or a GitHub App for the agent.
- CODEOWNERS: code-owner review can't be enforced when one login writes and approves.
- Checkpoint refs, separate candidate branches, an immutable plan-file workflow.
- Provisional-choice labels; a new ADR on authority (amend existing ADRs instead).
- Tag or release rulesets (revisit at M5 with D3); strict up-to-date checks; a merge queue.
- A supervisor or infrastructure agent; a hosted coding agent; a disposable governance test repo.
- Splitting LOG.md or consolidating ADRs.
- Launch profiles and context-measurement studies.
