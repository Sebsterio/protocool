# Audit plan · 25 December 2026

Written before the audit, and kept as it was. The [README](README.md) has the result.

**Request** (Sebastian, 2026-12-25): "start a broad audit of the codebase. plan it first. use sub-agents with the
appropriate model and effort levels for each step. report your findings in the docs/audits directory in the repo."

**Goal:** find what is wrong, risky or missing before M7 makes the app public. Report only, change no code.
**Revision:** `main` at `0f023c5`, after the night's work on M6b. The last audit is
[2026-12-11](../2026-12-11/README.md), of `main` at `a16287d`. It ran nothing; this one also runs the code.

## Steps

1. **Baseline** (orchestrator): install on Node 26, lint, typecheck, every Vitest project, the production build and
   all the end-to-end tests, so that later findings start from a known state.
2. **Domain audits**, one subagent each, in waves of three because the machine has four cores.
3. **Challenge:** the orchestrator re-checks every finding of high or medium severity in the code, or by running it.
   What doesn't hold is dropped or lowered, and the report says which.
4. **Report:** one file per domain, and a README that ranks what to do.

| | Domain | Model, effort | Why |
|---|---|---|---|
| B1 | Local data and sync | opus, xhigh | Silent data loss is the worst failure; needs reasoning about races |
| B2 | Accounts, security and privacy | opus, xhigh | An error is costly, and evidence can conflict |
| B3 | Server, API and database, with the hang in #356 | opus, high | Concurrency and transactions |
| B4 | Client architecture and React code | sonnet, high | Mostly reading against the written rules in ADR 0034 |
| B5 | Behaviour against the spec | sonnet, high | Wide, one requirement at a time |
| B6 | Accessibility, phones and browser support, with #377 | opus, high | Judgment on assistive technology; no iPhone to test on |
| B7 | Performance, measured | sonnet, high | Measuring, with a defined method |
| B8 | Test quality | sonnet, high | Reading, with a few deliberate breakages to see if tests notice |
| B9 | CI, releases, backup, dependencies and agent guardrails | opus, high | Production and recovery paths; one mistake is expensive |
| B10 | Documentation, and what became of the last audit's findings | sonnet, medium | Comparing texts with code |

Auth, sync, data isolation and security get `xhigh`, as CLAUDE.md asks for reviews of them.

## Rules for the subagents

- Work in a copy; never change the checkout, GitHub or anything hosted. No production traffic.
- Every finding needs `path:line`, a concrete failure scenario, and how it was checked: reproduced, or read only.
- Known open issues are named as such and not counted as new.
- Severity: **high** loses or exposes data, or blocks a main task; **medium** is wrong in a realistic case; **low** is
  everything else worth fixing.
