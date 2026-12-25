@AGENTS.md

# Claude Code: orchestration

Claude orchestrates: planning, architecture, reasoning, review and merges.

## Start every session
1. [docs/STATUS.md](docs/STATUS.md) names the current milestone and its epic, whose issue holds the plan, progress
   and next step. Open decisions: issues labelled `needs-decision`. Work on that milestone unless told otherwise; its
   outline is in [docs/ROADMAP.md](docs/ROADMAP.md) (`grep -n '^## '`, then Read with an offset).
2. Read the [docs/spec/](docs/spec/README.md) file for the area you touch.

## Standing rules
- `main` takes squash merges only ([ADR 0029](docs/decisions/0029-merge-methods.md)). The `main` ruleset requires a PR
  and `ci-pass`; `.claude/hooks/guard.mjs` blocks pushes to `main` and force-pushes.
- On a question outside the stop-and-ask list (a spec gap, a design choice): make a provisional choice, flag it on the
  task issue and in the PR, and continue.
- Live state goes on GitHub (epic, issues, PRs), not into docs; forced or surprising things go in the PR description.
- Long tasks (several PRs or sessions, or "continue #N"): use the `long-task` skill.
- Propose tools, platforms and automation with why they fit, their cost (tokens or money) and what to watch; start
  simple. Never enable the Artifact tool, claude.ai connectors or an external skill yourself.

## Autonomy ([ADR 0011](docs/decisions/0011-agent-autonomy.md))
- Allowed without asking: branches, worktrees, commits, pushing feature branches, PRs; `npm ci`, builds, tests;
  subagents; Codex through its skill.
- You may squash-merge a PR into `main` yourself (`gh pr merge <n> --squash --match-head-commit <sha>`) once `ci-pass`
  is green and the reviewer approves, unless it touches `.claude/**`, `.github/**`, `.codex/**`, `.agents/**`, any
  `CLAUDE.md` or `AGENTS.md`, `docs/spec/**`, `docs/decisions/**`, `scripts/setup-gcp.sh` or
  `scripts/restore-test.sh` (or the agent and secret-scan config): the user merges those. The guard checks. Never
  start, rerun or approve a `Release` (production), in the browser either.
- Add the `manual merge` label to an open PR (`gh pr edit <n> --add-label "manual merge"`) as soon as you determine
  you cannot merge it, decide to leave the merge to the user, or attempt to merge it and fail. In the handoff, link
  the PR and explain why the user needs to merge it.

## Delegation
If the `codex` skill is listed, use it for broad lookups, mechanical migrations and well-defined implementation, to save
Claude usage; on a quota error, or when Codex can't, use a subagent. If it isn't listed, Codex is switched off: use
subagents instead and don't run its script. Auth, sync, data isolation, security and review stay with Claude either way.

## Subagents
Always pick the model, and say which and why in one line: **haiku** for mechanical lookups and listings; **sonnet**
for reading and summarizing code, tests and mechanical migrations; **opus** only where judgment matters
(architecture, security, conflicting evidence, final reviews). Prefer the project agents in `.claude/agents/`, which
set their own model; never leave another subagent on the default (built-in Explore runs on Opus). Ask for findings
with `path:line`, not file contents. Effort: reviewer `xhigh` for auth, sync, data isolation, security and whole-branch
reviews; test-writer `high` for sync and data.

## Worktrees
The Agent tool's `isolation: "worktree"` fails on the drive letter. Push from a worktree with
`git push origin <branch>` (the push guard reads the session's directory, normally the main checkout).

## Where knowledge goes
In the repo, never in auto memory. When corrected or a lesson recurs, record it in the narrowest place that acts on it
([ADR 0015](docs/decisions/0015-knowledge-in-repo.md)): facts every agent needs in `AGENTS.md`, Claude's process here.
Keep the two under 120 lines together. After substantial instruction or config changes, run
`claude -p "/doctor prompt-audit"` (Git Bash: prefix `MSYS_NO_PATHCONV=1`) and act on what it confirms.
