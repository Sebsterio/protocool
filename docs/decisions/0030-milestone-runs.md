# 0030. Autonomous milestone runs

- Date: 2026-12-05
- Status: Superseded by [0011](0011-agent-autonomy.md) (amended 2026-12-11): runs, the marker, the installer and
  the run-only guards are retired. Long tasks run on a GitHub issue instead (workflow overhaul, #185).
- Supersedes: [0028](0028-m4-integration-branch.md)
- Amends: [0011](0011-agent-autonomy.md) while a run is active

## Context
M4 ran unattended on an integration branch under ADR 0028, and it worked: 12 steps, each reviewed and merged into `m4`,
then one review and one rebase-merge into `main` by the user. But the machinery was written for M4 alone: the branch
name, the hooks, CI's push triggers, a ruleset and the runbook all said `m4`, and starting another run would have
meant editing every guardrail file again. The guards also cost time outside the run: the edit guard blocked read-only
commands that only mentioned `.env` or `.claude/`, and plan files under `~/.claude/plans/`.

## Decision
- **When a run fits:** the milestone is a sequence of step issues, each with a "Done when", and its design choices are
  settled in the issues or ADRs before it starts. Planned stops are marked in the epic. Otherwise, work attended.
- **Integration branch `run/<milestone>`** (for example `run/m4b`), branched from `main`. Step PRs go into it. One
  permanent ruleset covers `refs/heads/run/**`: PR and `ci-pass` required, squash only, no force push, no deletion.
  CI runs on pushes to `main` and `run/**`. Starting a run needs no guardrail edits.
- **The run marker** `<git-common-dir>/milestone-run.json` says a run is active and holds its parameters: milestone,
  branch, epic and tracking issue. It is a file, not an environment variable, because every worktree shares it, it
  survives restarts and subagents, it is never committed, and it is easy to inspect. `node .claude/hooks/run.mjs
  start|status|end` writes, shows and removes it.
- **While a marker is active**, ADR 0011 is amended: Claude may squash-merge a step PR into the active `run/<m>`
  branch when `ci-pass` is green on its head, the reviewer agent approves, and the PR changes no guardrail path
  (`.claude/**`, `.github/**`, `CLAUDE.md`, `.env` files, the marker). Guardrail files are the user's for the whole
  run: Claude posts the diff on the run's tracking issue, and the user applies it.
- **Enforcement layers:**

  | Always on (project `settings.json`) | Only while a run is active |
  |---|---|
  | `guard-push`: no push to `main`, `master` or `run/**`, no force push, no `--mirror` or `--all` | User-level copies of every guard, installed by `run.mjs start`, so an edit in the repo can't switch them off |
  | `guard-merge`: ADR 0011 into `main`, squash only, `--match-head-commit`, `ci-pass`; no admin, API-write (except creating or editing milestones) or token commands. A PR into any other branch is the user's | `guard-merge` allows the self-merge into the active `run/<m>` branch (conditions above) |
  | Secrets: `.env` Read deny rules; `guard-edit` blocks shell commands and edits that touch a `.env` file (not `.env.example`, not a grep pattern) | `guard-edit` blocks edits to guardrail files; `~/.claude/plans/` stays writable |
  | | `session-pointer` tells Claude, after compaction or a resume, to re-read the runbook |

- **Into `main`:** Claude opens `run/<m>` → `main` with a final whole-branch review by the reviewer agent at `xhigh`.
  The user reviews it and rebase-merges it ([ADR 0029](0029-merge-methods.md)), so `main` keeps one commit per step.
- **Runbook:** the `milestone-run` skill, with `disable-model-invocation: true` so its description costs no context
  outside a run. Precedence during a run: the step issue > the ADRs > the runbook > CLAUDE.md. The start and end
  checklist is `docs/milestone-runs.md` *(removed since)*.

## Consequences
- Any later milestone can run unattended by following the checklist; the only GitHub change is the branch itself.
- Outside a run, Claude can edit `.claude/**` and `CLAUDE.md` on feature branches as for any file. ADR 0011 still keeps
  those PRs for the user to merge, and `guard-merge` enforces it.
- The shell checks in `guard-edit.mjs` remain heuristics. The merge guard's path check and the user's final review
  are the backstops.
- A marker left behind after a run re-enables the run-only guards; `run.mjs status` shows it and `run.mjs end` clears it.
