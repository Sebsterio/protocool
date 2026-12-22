# 0037. The app is named Protocool, and workspace packages use the @app scope

- Date: 2026-12-22
- Status: Accepted

## Context
The app was called "Workout Optimizer", and that name was also in the package names, every shared import, the IndexedDB
name and a request header. The user chose the final name, Protocool, before the first deployment (M5), while no
deployed data or installed app depends on the old one.

## Decision
- The app, the root package and the GitHub repo (`Sebsterio/protocool`) are named **Protocool** / `protocool`.
- The workspace packages are `@app/client`, `@app/server` and `@app/shared`. The scope is neutral, so another rename
  wouldn't touch the imports. The packages are private and never published; npm links them from the workspaces.
- The IndexedDB database is `protocool`, with no migration: nothing is deployed, and the user accepts losing local
  browser data. The client-IP header ([0024](0024-auth-better-auth.md)) is `x-protocool-client-ip`.
- "Protocool" is not "protocol", which stays the domain term ([general.md](../spec/general.md#naming)).
- Unchanged: the frozen history (`docs/LOG.md`, `docs/ROADMAP-ARCHIVE.md`, `docs/audits/`, `docs/workflow-audit/`), the
  `wo-` worktree prefix and existing local folder names.

## Consequences
- A browser that used the app before starts with an empty database and has to sign in again; synced data comes back
  from the server. The old `workout-optimizer` database stays in that browser until its site data is cleared.
- Old GitHub links redirect only while no other repo of the account takes the name `workout-optimizer`.
- Changing `DB_NAME` again after the first deployment would need a migration.
