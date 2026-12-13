---
name: long-task
description: 'Run work that spans several PRs or sessions from one GitHub task issue, with handoff comments for resume. Use when the user starts a multi-step task or says "continue #N".'
---

# Long task

One GitHub issue per long task holds its state. Keep state only there and in branches and PRs: no notes files and no
plans in `~/.claude`.

## Start
- Find or create the task issue. For milestone work it is the milestone's epic. Its body holds the plan as a
  checklist, one item per step (normally one PR each).
- Open one PR per step into `main`, unless the plan names another shape (D6 in `docs/workflow-audit/REQUIREMENTS.md`).

## Resume ("continue #N")
1. Read the issue body and its latest handoff comment. `git fetch`, then check the state it names: `gh pr view` and
   `gh pr checks` for every linked PR not yet merged, and `git status` in the worktree it names (if the worktree is
   gone, recreate it from the pushed branch).
2. Repair ticked items first: fix a red PR; untick an item whose PR was closed unmerged, and say so in the next handoff.
3. If the state still matches, do the handoff's next action. If not, take the first unticked item whose prerequisites
   are merged (or, on a task branch, committed to it).

## While working
- Tick an item and link its PR once the PR is open and `ci-pass` is green. Merging follows CLAUDE.md's Autonomy section.
- Flag provisional choices as CLAUDE.md's Standing rules say.
- When a step hits AGENTS.md's stop-and-ask list, ask on the issue, then go on with unticked items that don't depend on it.
  Stop only when none remain.

## Handoff comment
Post one at every pause: after each step's PR, before stopping, when blocked, and when context runs long (compaction or
a usage limit may come next). Commit and push work in progress first, so nothing lives only on this machine. It says:
- **Done:** items finished, with PR links and who merges each.
- **In progress:** branch, worktree path, uncommitted or unpushed state (should be none).
- **Next:** the one next safe action, concrete enough for a fresh session.
- **Blocked:** open questions, each with what it waits on.
- **Provisional choices** made since the last handoff.

## Notify
Use the PushNotification tool only when the task is done or when you are blocked with nothing independent left. Lead
with what the user must act on, such as "#N blocked: needs approval for package X". Not for routine progress.

## Done
All items ticked, and every linked PR merged or open and green: post a final handoff (what's left is only merges by
the user), and notify.
