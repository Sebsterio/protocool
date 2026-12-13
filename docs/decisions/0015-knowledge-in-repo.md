# 0015. Project knowledge lives in the repo

- Date: 2026-12-02
- Status: Accepted

## Context
Sessions run both locally and in the cloud. Auto memory stays on one machine and never reaches cloud sessions. Long
instruction files also go stale and start to contradict themselves.

## Decision
- Project knowledge lives in the repo.
- Record each correction or recurring lesson in the narrowest place that fits:
  - a nested `CLAUDE.md` for one area;
  - `.claude/rules/` with `paths:` for file-type conventions;
  - a skill for a repeatable procedure;
  - an ADR for a decision.
- Keep the root `CLAUDE.md` under 100 lines.
- (Superseded by the 2026-12-11 amendment.) At the end of each milestone, run `/doctor prompt-audit` and prune stale or conflicting instructions. (Note,
  2026-12-03: `/doctor` is a built-in command only the user can run; Claude audits the instructions itself.)
- (Superseded by the 2026-12-11 amendment.) Session-start docs hold only what is current (added 2026-12-03). `docs/STATUS.md` is a snapshot, history goes to
  `docs/LOG.md`, and a closed milestone's detailed plan moves to `docs/ROADMAP-ARCHIVE.md`. The log is searched on
  demand, not read at start. A lesson that still applies is put where it acts, not left only in the log. Why: after
  M2, about 7.5k of the roughly 10k tokens read at each session start were history, some of it superseded, and the
  log grows with every milestone.
- (Superseded by the 2026-12-11 amendment.) `docs/STATUS.md` stays at most 30 lines (added 2026-12-05). Evidence and narrative go to `docs/LOG.md`.

## Amendment, 2026-12-11: live state on GitHub, frozen history
The workflow overhaul (#185, D10 in `docs/workflow-audit/REQUIREMENTS.md`) replaces the per-step doc upkeep above:
- Live state is on GitHub: a milestone's plan, progress and next step are in its epic; open decisions are issues
  labelled `needs-decision`; what was decided, forced or surprising goes in the PR description. `docs/STATUS.md` is a
  pointer of 10 lines or fewer (the milestone, its epic, the label, where history lives) that changes only when a
  milestone opens or closes.
- `docs/LOG.md` and `docs/ROADMAP-ARCHIVE.md` are frozen as searchable history through M4a: no new entries. A closed
  milestone's detail lives in its closed epic, and its ROADMAP section shrinks to one line.
- Lessons go where they affect decisions: a nested `CLAUDE.md`, a path-scoped rule, a skill, an ADR, or the code
  itself (such as a comment at the job in `ci.yml`), never only in a history file.
- The per-milestone prompt audit and pruning step is no longer required: Claude runs `claude -p "/doctor prompt-audit"`
  after substantial instruction or config changes (REQUIREMENTS.md; the headless run is first tried in the overhaul's
  Phase 5).

## Consequences
- No project facts go into auto memory.
- Every milestone's done condition includes the pruning step (until the 2026-12-11 amendment).
- Instructions are reviewed like code: they change only through PRs, and an agent never merges its own changes to
  `.claude/**` or `CLAUDE.md`.

## Amendment, 2026-12-13: AGENTS.md and a shared line budget
With Codex delegation ([0035](0035-codex-delegation.md)):
- Facts and rules that every agent needs are in the root `AGENTS.md`; the root `CLAUDE.md` imports it and holds only
  Claude's process.
- The two together stay under 120 lines. This replaces the 100-line limit on `CLAUDE.md`.
- An agent never merges its own changes to `AGENTS.md`, as with `CLAUDE.md`.
