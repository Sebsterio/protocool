# 0035. Claude delegates bounded work to Codex

- Date: 2026-12-13
- Status: Accepted

## Context
Claude usage is the scarce budget. The OpenAI Codex CLI can take bounded work, run through
`.claude/skills/codex/run.mjs` (#260). It was tried on real tasks (#261).

## Decision
Claude orchestrates and reviews; Codex may do the following.

| Task | Model and effort | Tried in #261 |
|---|---|---|
| Multi-file behaviour surveys and inventories that need judgment | `gpt-6.2-sol`, low | yes |
| Counts and reference lists across many files | `gpt-6-luna`, low; on failure `gpt-6.2-sol` | yes |
| Tests and well-defined implementation | `gpt-6.2-sol`, medium | one test |
| Mechanical migrations, hard but bounded debugging | `gpt-6.2-sol`, medium or high | no |

- A question that one or two commands answer is not delegated.
- A prompt carries the facts it needs from the issue: a Codex run has no network.
- Claude keeps auth, sync, data isolation, security, the guard, CI, the spec, ADRs, dependencies, git, GitHub and
  review. Claude checks what Codex claims before relying on it.

## Access limits
- The sandbox limits writes and network access, not reads. Everything Codex reads goes to OpenAI.
- A path is closed to it only by a Windows deny rule on its two sandbox accounts, which the user makes and checks (the
  `codex` skill). Tasks carry no secrets or personal details.
- Lookups can run from a clean worktree, which holds no untracked files. That narrows what Codex comes across, not what
  it can read.

## Measured (2026-12-13, five tasks and one failed run)

| Task | Run | Time | Codex tokens in (cached) / out | Claude tokens (estimate) |
|---|---|---|---|---|
| Colour inventory | luna, failed: found no way to read files | 33 s | 10,888 (0) / 88 | with the retry, about 2.5k |
| Colour inventory, retry | sol low | 97 s | 95,903 (76,672) / 2,406 | |
| Dialogs and navigation | sol low | 71 s | 325,348 (279,168) / 2,386 | about 2k |
| Archived targets in Statistics | sol low | 49 s | 175,387 (147,328) / 1,339 | about 1k |
| Test for the health ping timeout | sol medium | 189 s | 389,835 (355,840) / 5,620 | about 4k |
| Lodash dependency chains | luna | 26 s | 63,186 (45,952) / 837 | about 700 |

- Every completed run's checked claims held. No fix round was needed; the reviewer found one weak assertion in the test.
- Claude's figures are estimated from text size. The subagent each task would have used was not run, so the saving is
  not measured. Codex's cost in money was not measured.
- Two tasks were poorly chosen: the Statistics page was not built yet, and `npm ls` answers the dependency question.

## Consequences
- Surveys and tight implementations are where delegating pays: much reading or writing for a short prompt and check.
- Review is unchanged, so its cost comes on top of an implementation run.
- A new Codex version stops edit runs until the sandbox is checked again.

Note, 2026-12-14 (the user's decision, for M4b only): to save Claude usage, Codex reviews M4b's PRs in place of the Claude
`reviewer`, as a read-only `lookup` with `gpt-6.2-sol` at high effort. It counts as the reviewer's approval in
[0011](0011-agent-autonomy.md). Claude checks each finding before acting on it, and reads the diff itself when Codex also
wrote it. One Claude `reviewer` pass covers the whole milestone at its end. After M4b, review returns to Claude.
