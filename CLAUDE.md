# Workout Optimizer

Local-first workout tracker PWA (Express + MongoDB API, React SPA, TypeScript), revived from a 2020
prototype as an open-source (MIT) portfolio product. One developer; Claude orchestrates.

## Start every session
1. [docs/STATUS.md](docs/STATUS.md) names the current milestone and its epic, whose issue holds the plan, progress
   and next step. Open decisions: issues labelled `needs-decision`. Work on that milestone unless told otherwise; its
   outline is in [docs/ROADMAP.md](docs/ROADMAP.md) (`grep -n '^## '`, then Read with an offset).
2. Read the [docs/spec/](docs/spec/README.md) file for the area you touch (requirement IDs; domain terms in `general.md`).
3. As needed: [docs/PRODUCT.md](docs/PRODUCT.md) (intent, scope), [docs/decisions/](docs/decisions/README.md) (ADRs).
   `docs/LOG.md` and `docs/ROADMAP-ARCHIVE.md` are frozen history; grep them only when needed.

The user is the source of intent, recorded in docs/spec/. When code, tests or docs disagree with the spec, the spec wins. When it is silent, make a provisional choice (below); don't infer intent from code, which shows only what exists.

## Standing rules
- Never commit or push to `main`: work goes through feature branches and PRs, squash-merged
  ([ADR 0029](docs/decisions/0029-merge-methods.md)). The `main` ruleset requires a PR and `ci-pass`;
  `.claude/hooks/guard.mjs` blocks pushes to `main` and force-pushes.
- Stop and ask only for money, accounts or hosted resources on outside services, secrets, data loss, new permissions,
  a tool or package no approved plan names, and anything irreversible (such as rewriting git history). Any other open question (a spec gap, a design choice):
  make a provisional choice, flag it on the task issue and in the PR, and continue.
- Verify with commands before calling anything done. Live state goes on GitHub (epic, issues, PRs), not into docs;
  forced or surprising things go in the PR description.
- Long tasks (several PRs or sessions, or "continue #N"): use the `long-task` skill.
- Propose tools, platforms and automation with why they fit, their cost (tokens or money) and what to watch; start
  simple. Never enable the Artifact tool, claude.ai connectors or an external skill yourself. Before adding or bumping
  a package, read `.claude/rules/dependencies.md`.

## Autonomy ([ADR 0011](docs/decisions/0011-agent-autonomy.md))
- Allowed without asking: branches, worktrees, commits, pushing feature branches, PRs; `npm ci`, builds, tests;
  subagents.
- You may squash-merge a PR into `main` yourself (`gh pr merge <n> --squash --match-head-commit <sha>`) once `ci-pass`
  is green and the reviewer approves, unless it touches `.claude/**`, `.github/**`, any `CLAUDE.md`, `docs/spec/**` or
  `docs/decisions/**` (or the agent and secret-scan config): the user merges those. The guard checks.
- Add the `manual merge` label to an open PR (`gh pr edit <n> --add-label "manual merge"`) as soon as you determine
  you cannot merge it, decide to leave the merge to the user, or attempt to merge it and fail. In the handoff, link
  the PR and explain why the user needs to merge it.

## Subagents
Always pick the model, and say which and why in one line: **haiku** for mechanical lookups and listings; **sonnet**
for reading and summarizing code, tests and mechanical migrations; **opus** only where judgment matters
(architecture, security, conflicting evidence, final reviews). Prefer the project agents in `.claude/agents/`, which
set their own model; never leave another subagent on the default (built-in Explore runs on Opus). Ask for findings
with `path:line`, not file contents.
Effort: reviewer `xhigh` for auth, sync, data isolation, security and whole-branch reviews; test-writer `high` for
sync and data.

## Token discipline
- Skip `node_modules/`, lockfiles (note versions only), `client/dist/` and assets. Read narrowly: manifests and
  entry points first.
- Git history was mined once into PRODUCT.md and the ADRs; don't mine it again unless asked.
- Never read, print or log `.env` values; refer to variables by name only.

## Where knowledge goes
In the repo, never in auto memory. When corrected or a lesson recurs, record it in the narrowest place that acts on it
([ADR 0015](docs/decisions/0015-knowledge-in-repo.md)). Keep this file under 100 lines. After substantial instruction
or config changes, run `claude -p "/doctor prompt-audit"` (Git Bash: prefix `MSYS_NO_PATHCONV=1`) and act
on what it confirms.

## Repo layout
npm workspaces `server/`, `client/` and `shared/`, all TypeScript (strict, no JS in `client/src`).
- Shared (`shared/src/`): the Zod API contract (`contract.ts`, `endpoints.ts`), sync schemas (`sync.ts`), the HLC (`hlc.ts`).
- Server (`server/`): Express API; its layout, `.env` variables and run modes are in `.claude/rules/server.md`.
- Client (`client/src/`, Vite + React): `data/` Dexie layer (the only code touching IndexedDB), `sync/`, `api/`,
  `contexts/`, `containers/*` pages and features (`x.page.tsx` is a route's page; `x.container.tsx` connects data and
  contexts to the presentational `x.tsx`), `components/*`, `style/`.
- Tests: `test/api`, `test/e2e`, `shared/test`, `client/test/unit` (incl. `data/`, `sync/`), `client/test/component`.

## Commands (more in the README)
- `npm ci` (one root lockfile). `npm run dev`: API on :5000, Vite on :3000 (proxies `/api`).
- `npm run lint` (ESLint in every workspace, then stylelint; fails on any warning) and `npm run typecheck`.
- `npm test`: every Vitest project, no `.env` needed (more in `.claude/rules/tests.md`). End-to-end: see
  `test/e2e/CLAUDE.md`; never run `test:e2e:ui`/`:debug` (user-only; they block).
- Prettier: `npx prettier --config client/.prettierrc.js` on the code files you changed only (no root config). Never
  on docs.

## Environment
Windows with PowerShell 5.1 (no `&&`) and Git Bash. Node 26.14, npm 11, gh 2.106. No Docker.
- Worktrees and other scratch folders go only in the project's parent folder, by hand (`../wo-<name>`; the Agent
  tool's `isolation: "worktree"` fails on the drive letter). Push from one with `git push origin <branch>` (the push
  guard reads the session's directory, normally the main checkout).
- Background dev servers can leave node children on :3000/:5000/:5055 that also lock a worktree; end them by PID.

## Conventions
- Branches `feat/`, `fix/`, `chore/`, `docs/`, `test/` plus a short kebab-case name; one concern per PR.
  Conventional Commits.
- Every PR description says what changed, why, and how it was verified (commands and results).
