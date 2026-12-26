# Architecture Decision Records

Each file is one decision: its context, the decision itself, and its consequences. A record is never edited to
reverse a decision. Instead, add a new record and mark the old one `Superseded by NNNN`. Name new files
`NNNN-short-title.md`, and keep each one short.

| # | Decision | Status |
|---|---|---|
| [0001](0001-showcase-first.md) | Showcase first; revenue is a bonus | Accepted |
| [0002](0002-v1-scope.md) | v1 scope | Accepted |
| [0003](0003-theming-tokens-first.md) | Theming: design tokens first, editor after v1 | Accepted (timing amended by 0027) |
| [0004](0004-monetization-deferred.md) | Monetization deferred; v1 is free | Accepted |
| [0005](0005-license-mit.md) | Keep the MIT license | Accepted |
| [0006](0006-budget-free-tiers.md) | Budget: free tiers only | Accepted |
| [0007](0007-claude-capacity.md) | Agent capacity: Claude Max 5x | Accepted |
| [0008](0008-evolve-in-place-typescript.md) | Evolve in place, TypeScript first | Accepted (principle) |
| [0009](0009-hosting-cloud-run.md) | Hosting: a container on Cloud Run | Accepted (confirmed 2026-12-24) |
| [0010](0010-cicd-previews-no-staging.md) | CI/CD: PR checks, previews, releases on approval, no staging | Accepted (amended 2026-12-22, 2026-12-24, 2026-12-25) |
| [0011](0011-agent-autonomy.md) | Agent autonomy and the low-risk merge policy | Accepted (amended 2026-12-11, 2026-12-13, 2026-12-22, 2026-12-24, 2026-12-25) |
| [0012](0012-repo-housekeeping-and-secrets.md) | Repo housekeeping; rotate secrets, no history rewrite | Accepted |
| [0013](0013-start-fresh-data.md) | Start fresh: no data migration | Accepted |
| [0014](0014-local-dev-database.md) | Local dev database | Accepted |
| [0015](0015-knowledge-in-repo.md) | Project knowledge lives in the repo | Accepted |
| [0016](0016-typescript-workspaces-shared-schemas.md) | TypeScript, npm workspaces and shared Zod schemas | Accepted |
| [0017](0017-vite.md) | Vite replaces Create React App | Accepted |
| [0018](0018-react-19.md) | React 19 | Accepted |
| [0019](0019-test-stack.md) | Test stack | Accepted |
| [0020](0020-sync-per-record.md) | Sync: our own per-record sync | Accepted (superseded in part by 0032; amended 2026-12-24, 2026-12-25) |
| [0021](0021-database-mongodb.md) | Database: stay on MongoDB, with a structured data model | Accepted (superseded in part by 0032 and 0033) |
| [0022](0022-state-dexie.md) | Client state: Dexie as the store, TanStack Query for server data | Accepted (superseded in part by 0032; amended 2026-12-24, 2026-12-25) |
| [0023](0023-express-5-zod-contract.md) | Server: Express 5 with a shared Zod API contract | Accepted (amended 2026-12-25) |
| [0024](0024-auth-better-auth.md) | Auth: Better Auth with cookie sessions, and password reset by email | Accepted (amended 2026-12-22, 2026-12-23, 2026-12-25) |
| [0025](0025-react-router-8.md) | Router: React Router 8 in declarative mode | Accepted |
| [0026](0026-pwa-vite-plugin-pwa.md) | PWA: vite-plugin-pwa for the app shell | Accepted (amended 2026-12-24) |
| [0027](0027-styling-plain-css-tokens-after-m4.md) | Styling: plain CSS custom properties, with the token work after M4 | Accepted |
| [0028](0028-m4-integration-branch.md) | M4 runs unattended on an integration branch | Superseded by 0030, then retired |
| [0029](0029-merge-methods.md) | Merge methods: squash by default, rebase for integration branches | Accepted |
| [0030](0030-milestone-runs.md) | Autonomous milestone runs | Superseded by 0011 (amended) |
| [0031](0031-performance-no-ssr.md) | Performance: no SSR, and the tuning pass just before v1 | Accepted (amended 2026-12-25) |
| [0032](0032-entry-model.md) | The entry model: lines, a planned or done level, and the protocol additions | Accepted (superseded in part by 0033 and 0042) |
| [0033](0033-targets-per-protocol.md) | Each protocol owns its targets | Accepted |
| [0034](0034-client-conventions.md) | Client code conventions: layers, ids, drafts, commits, failures, naming | Accepted (amended 2026-12-13, 2026-12-25) |
| [0035](0035-codex-delegation.md) | Claude delegates bounded work to Codex | Accepted (note for M4b, 2026-12-14) |
| [0036](0036-theming-tokens-and-first-paint.md) | Design tokens, themes and modes, and how they reach the first paint | Accepted (amended 2026-12-14, 2026-12-22, 2026-12-24) |
| [0037](0037-rename-to-protocool.md) | The app is named Protocool; workspace packages use the neutral `@app` scope | Accepted |
| [0038](0038-account-limits.md) | Limits on what one account can store, publish and request | Accepted (numbers provisional; amended 2026-12-25) |
| [0039](0039-archived-targets.md) | Archived targets keep their definition in a record of their own | Accepted |
| [0040](0040-tracker-skins.md) | Two skins for the tracker's grid, as an attribute on `<html>` | Accepted (amended 2026-12-25) |
| [0041](0041-emergency-switches.md) | Switches in the database that turn off publishing or sign-ups without a release | Accepted (design provisional) |
| [0042](0042-a-log-makes-the-level-done.md) | A log makes the level done, worked out from the lines and not stored | Accepted (which log does it is open) |
