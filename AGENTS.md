# Protocool

Local-first workout tracker PWA (Express + MongoDB API, React SPA, TypeScript), revived from a 2020 prototype as an
open-source (MIT) portfolio product. One developer. "Protocool" is the app, "protocol" a domain term: never swap them.
These are the rules for every agent; Claude Code also reads [CLAUDE.md](CLAUDE.md), which holds the orchestration.

## Intent
The user is the source of intent, recorded in [docs/spec/](docs/spec/README.md) (requirement IDs; domain terms in
`general.md`). When code, tests or docs disagree with the spec, the spec wins. When it is silent, make a provisional
choice and say so in your report or PR; don't infer intent from code, which shows only what exists.

## Safety
- Never read, print or log `.env` values or other credential files; refer to variables by name only.
- Never commit or push to `main`; work goes through feature branches and PRs.
- Stop and ask only for money, accounts or hosted resources on outside services, secrets, data loss, new permissions,
  a tool or package no approved plan names, and anything irreversible (such as rewriting git history).
- Before adding or bumping a package, read `.claude/rules/dependencies.md`.
- Agents other than Claude Code leave commits, pushes and GitHub writes to it or to the user, unless told otherwise.
- Verify with commands before calling anything done.

## Read before editing
Claude Code loads the rule and nested files by itself; other agents open them.

| Working on | Read |
|---|---|
| any behaviour | the area's file in [docs/spec/](docs/spec/README.md) |
| `client/src/` | `.claude/rules/client.md`, [ADR 0034](docs/decisions/0034-client-conventions.md) |
| `server/` | `.claude/rules/server.md` |
| tests | `.claude/rules/tests.md`, [ADR 0019](docs/decisions/0019-test-stack.md), `test/api/CLAUDE.md`, `test/e2e/CLAUDE.md` |
| any `package.json` | `.claude/rules/dependencies.md` |
| intent, scope, past decisions | [docs/PRODUCT.md](docs/PRODUCT.md), [docs/decisions/](docs/decisions/README.md) |

## Token discipline
- Skip `node_modules/`, lockfiles (note versions only), `client/dist/` and assets. Read narrowly: manifests and
  entry points first.
- `docs/LOG.md` and `docs/ROADMAP-ARCHIVE.md` are frozen history; grep them only when needed. Git history was mined
  once into PRODUCT.md and the ADRs; don't mine it again unless asked.

## Repo layout
npm workspaces `server/`, `client/` and `shared/`, all TypeScript (strict, no JS in `client/src`). `backup/` is the daily backup's job.
- Shared (`shared/src/`): the Zod API contract (`contract.ts`, `endpoints.ts`), sync schemas (`sync.ts`), the HLC (`hlc.ts`).
- Server (`server/`): Express API; its layout, `.env` variables and run modes are in `.claude/rules/server.md`.
- Client (`client/src/`, Vite + React): `data/` Dexie layer (the only code touching IndexedDB), `sync/`, `api/`, `routes/`,
  `contexts/`, `containers/*` pages and features (`x.page.tsx` is a route's page; `x.container.tsx` connects data and
  contexts to the presentational `x.tsx`), `components/*`, `assets/`, `style/`, `utils/` (incl. service worker registration).
- Tests: `test/api`, `test/e2e`, `shared/test`, `client/test/unit` (incl. `data/`, `sync/`), `client/test/component`.

## Commands (more in the README)
- `npm ci` (one root lockfile). `npm run dev`: API on :5000, Vite on :3000 (proxies `/api`).
- `npm run lint` (ESLint in every workspace, then stylelint; fails on any warning) and `npm run typecheck`.
- `npm test`: every Vitest project, no `.env` needed. End-to-end: see `test/e2e/CLAUDE.md`; never run
  `test:e2e:ui`/`:debug` (user-only; they block).
- Prettier: `npx prettier --config client/.prettierrc.js` on the code files you changed only (no root config). Never
  on docs.

## Environment
Windows with PowerShell 5.1 (no `&&`) and Git Bash. Node 26.14, npm 11, gh 2.106. No Docker.
- Worktrees and other scratch folders go only in the project's parent folder, by hand (`../wo-<name>`).
- Background dev servers can leave node children on :3000/:5000/:5055 that also lock a worktree; end them by PID.

## Conventions
- Branches `feat/`, `fix/`, `chore/`, `docs/`, `test/` plus a short kebab-case name; one concern per PR.
  Conventional Commits.
- Every PR description says what changed, why, and how it was verified (commands and results).
