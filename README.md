# Protocool

Protocool is a workout tracker that saves your training on your device. See what you trained, what you planned
and where you scheduled recovery days, all on one grid.

[**Try it**](https://protocool.online) and choose **Continue as guest**. You don’t need an account.

- **Plan and log workouts.** Copy a workout to another day. Check off each line as you go.
- **See recovery days.** Choose an intensity level after a workout. The Tracker shades the days you set aside for recovery.
- **Choose what to track.** A protocol groups the exercises or activities you track. Adapt the starter protocol or
  save a copy from the public library. Track steps on walks and sets, reps and weight on bench presses.
- **Review your progress.** See your streak, completed plans, training volume and highest values in Statistics.
- **Train offline.** After the first visit, you can log workouts without a connection. Sign in to sync across devices.

## Screenshots

![Wide Tracker showing workouts by day, with shaded recovery days and upcoming plans](docs/images/tracker-wide.png)

| Tracker on a phone | Entry dialog | Statistics |
| --- | --- | --- |
| ![Phone Tracker with walking, cardio and strength workouts](docs/images/tracker-phone.png) | ![Bench press entry with two logged lines and one planned line](docs/images/entry.png) | ![Training streak calendar and a chart showing 91% of lines completed over 14 days](docs/images/statistics.png) |

## Tech stack

Protocool is an installable web app built with React, TypeScript and Vite. Dexie stores workouts in IndexedDB.
The Express API uses MongoDB. The client and server share Zod schemas.

Read the [product overview](docs/PRODUCT.md), [architecture decisions](docs/decisions/) and [changelog](CHANGELOG.md).

It runs in browsers from 2023 or later (on an iPhone, iOS 16.4) that let a site store data on the device.

## Getting started (Windows)

The commands below are for PowerShell. Git Bash, macOS and Linux work the same way, except for setting environment variables.

### Prerequisites
- **Node 26** and **npm 11 or later**. The version is pinned in `.nvmrc`; with nvm-windows, run `nvm install 26` and
  `nvm use 26`.
- **A MongoDB replica set** (the server uses transactions, which a standalone `mongod` refuses). A free MongoDB Atlas
  cluster is one; your IP must be on its network access list. For a local `mongod`, start it with `--replSet rs0`, run
  `rs.initiate()` once in `mongosh`, and add `?replicaSet=rs0` to the connection string.

### Configure
Copy the example env file and fill in the values:

```powershell
Copy-Item .env.example .env
```

| File | Variable | Required | Meaning |
|---|---|---|---|
| `.env` | `MONGO_URI` | yes | MongoDB connection string |
| `.env` | `MONGO_DB_NAME` | no | The database to use, instead of the one `MONGO_URI` names |
| `.env` | `BETTER_AUTH_SECRET` | yes | Secret Better Auth uses to sign session cookies and encrypt its data; at least 32 random characters (see below) |
| `.env` | `APP_URL` | yes | The origin the browser uses for the app: `http://localhost:3000` in development (the Vite dev server), the public `https://` address in production. The server accepts state-changing requests only from this origin, and marks the session cookie `Secure` when it starts with `https:` |
| `.env` | `PORT` | no | API port, default `5000` |
| `.env` | `NODE_ENV` | no | Set to `production` to serve the built client (see below) |
| `.env` | `LOG_LEVEL` | no | pino log level for the server's JSON logs, default `info` (`silent` turns them off) |
| `.env` | `GOOGLE_CLOUD_PROJECT` | no | on Cloud Run only: the project's id, so that Google can tie the log lines of a request together |
| `.env` | `RESEND_API_KEY` | no | [Resend](https://resend.com)'s key, for the emails that confirm an address or set a new password. Without it and `EMAIL_FROM` the server sends none, and says so |
| `.env` | `EMAIL_FROM` | no | The sender of those emails, such as `Protocool <hello@example.com>`; the server won't start with only one of the two |
| `.env` | `TRUST_PROXY_HOPS` | no | Number of proxies in front of the app, default `1`; the server won't start with an invalid value |

Make a `BETTER_AUTH_SECRET` with either of these, and paste the output into `.env` (never commit it or share it):

```powershell
openssl rand -base64 32
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### Install and run

```powershell
npm ci
npm run dev
```

The repo is one npm workspace project: `client/` (the React app), `server/` (the Express API) and `shared/` (code both
use). One `npm ci` at the root installs all three, from the one root `package-lock.json`.

`npm run dev` starts the API on http://localhost:5000 (restarted by `node --watch` on changes) and the Vite dev server
on http://localhost:3000, which proxies `/api` to the API. Open http://localhost:3000.

If Vite stops with "Found another Vite dev process for this project" although none is running (it happens on Windows
after a dev server is force-killed and its process ID is reused), delete `client/node_modules/.vite/lock` and start
again.

### Smoke test
With the API running, in a second terminal:

```powershell
node scripts/smoke.mjs
```

It signs up a throwaway user and signs in, pushes a protocol and an entry through `POST /api/sync` and pulls them
back, publishes the protocol to the library, lists, updates and unpublishes it, signs out (the session must stop working), then signs in
again and deletes the account with its data. It exits 0 on success and 1 on failure. Set `$env:BASE_URL` to test a
server that isn't on `http://localhost:5000`, and `$env:APP_URL` if the server's `APP_URL` isn't
`http://localhost:3000`.

### Production build

```powershell
npm run client-build
$env:APP_URL='http://localhost:5000'; $env:NODE_ENV='production'; npm start
```

The API then serves the built client from `client/dist` at http://localhost:5000. `APP_URL` must be that address here:
with the one for development, signing in and syncing are refused. This build has the service worker, so
after a rebuild the browser keeps showing the old version until you press **Reload** in the bar that offers the new one,
or close every tab of the app.
`npm run dev` has no service worker. Run
`Remove-Item Env:NODE_ENV, Env:APP_URL` afterwards, so that later `npm run dev` runs in the same terminal aren't in
production mode.

### Docker image
`docker build -t protocool .` makes one image with the API and the client build. It needs `MONGO_URI`,
`BETTER_AUTH_SECRET` and `APP_URL` at run time, and listens on `PORT` (default 5000). CI builds it for every pull request
with code changes and tests it with `node scripts/image-smoke.mjs protocool` (Linux only).

### Previews
Every pull request with code changes, except from a fork, gets its own copy of the app on Cloud Run with an empty
database. A comment on the pull request gives its URL. Both are removed when it closes (`.github/workflows/preview.yml`).

### Releases
Each commit of `main` has a version, such as 0.9.14, which the app shows beneath its logo and in Settings. The first two
numbers are the ones in the root `package.json`. To start a new series, set the version there to one that ends in `.0`, such
as 1.0.0: the commit that merges this has exactly that version. The last number then rises by one with each merge
(`scripts/version.sh`). A release shows its version before the approval, in the name of its `release` job and in the
summary, and then puts a tag on its commit, such as `v0.9.14`. Local builds and previews show "dev".

A merge to `main` doesn't change production. CI stores the image of every commit of `main` that passes. To release one,
the owner runs the `Release` workflow on GitHub (Actions, Release, Run workflow) and approves it; an empty commit field
means the newest. Right after a merge, the workflow first waits for CI, 10 to 15 minutes. The new version gets the
visitors only once it works. To go back, release the earlier commit: the summary of each release names the version before
it (`.github/workflows/release.yml`). That works for commits of the last 30 days and for the newest 10, because older
images are deleted.

The app's public address is `URL` in that workflow: `https://protocool.online`. The domain is registered at Namecheap, its
DNS is at Cloudflare, and a Cloud Run domain mapping leads it to the service. Its records there must stay "DNS only":
Cloudflare's proxy would be one more than the server counts on (`TRUST_PROXY_HOPS`), and all visitors would share the rate
limits. The service's own `run.app` address still shows the app, but refuses to log in or sync, because the server accepts
changes only from the public address.

Don't go back to a commit from before the service worker (M6, December 2026):
browsers that have it would keep showing the newer app, and an older server may refuse some of its changes.

### Backups
A Cloud Run job dumps the production database every night into a private bucket, which keeps each backup for 30 days
(`backup/`, set up by `scripts/setup-gcp.sh`). `scripts/restore-test.sh` restores one into a throwaway database, to show
that it works. Its header says how to restore for real.

### Alerts
`scripts/setup-gcp.sh` also creates two alerts for production, sent by email at most once an hour each: the app has an
error, and a backup failed. The workflow `Backup watch` fails when there has been no backup for two days, also when the
schedule is paused or deleted; GitHub emails about that. A third alert is set in Atlas, by hand and not by the script:
"Logical Size", which warns before the free database is full (0.5 GB, data and indexes uncompressed). To test the
script's alerts, run the backup without its bucket, which fails and stores nothing:
`gcloud run jobs execute backup --project=<production project id> --region=europe-west1 --update-env-vars=BUCKET=`

### Checks

```powershell
npm run lint        # ESLint (every workspace, eslint.config.js) and stylelint (client styles); fails on any warning
npm run typecheck   # TypeScript (tsc --noEmit) in every workspace
```

## Testing
The tests were written in M2 to pin the old behaviour through the migration, and M4 moved them to the new API and
data layer. None of them needs `.env` or the dev database.

```powershell
npm test                 # Vitest: API (test/api), shared (shared/test), client unit and data layer (client/test/unit) and component tests (client/test/component)
npm run test:api         # API tests only
npm run client-test      # client unit and data-layer tests (fake-indexeddb)
npm run client-build     # then the end-to-end tests:
npm run test:e2e         # Playwright, Chromium, against the production build on :5055
npm run test:e2e:ui      # the same tests in Playwright's UI mode, to run and inspect them yourself
npm run test:e2e:debug   # a visible browser that pauses before every step (Playwright Inspector)
npm run test:screens     # compares screenshots of the main screens with the committed ones (Windows only, not in CI)
npm run test:screens:update   # rewrites them after a deliberate change
```

- The API and end-to-end tests run against an in-memory MongoDB (mongodb-memory-server, version pinned in
  `package.json`): MongoDB 8.0 as a single-node replica set, which transactions need. The first run downloads it once
  to `~/.cache/mongodb-binaries` (about 800 MB on Windows).
- Before the first end-to-end run, install the browser: `npx playwright install --only-shell chromium`.
- To run the end-to-end tests at your own pace, install the full Chromium once (about 200 MB):
  `npx playwright install chromium`. Like `test:e2e`, both scripts test the production build, so run
  `npm run client-build` first after client changes.
  - `npm run test:e2e:ui` opens UI mode. Pick a spec or a single test and run it. Then step through its actions on the
    timeline, with a DOM snapshot, the network calls and the console for each one. Watch mode reruns a test when you
    edit it.
  - `npm run test:e2e:debug` opens a visible browser and the Playwright Inspector, paused before each action. Step
    through with the Inspector's buttons. Pass a file to debug just that spec:
    `npm run test:e2e:debug -- test/e2e/logout.spec.js`.
  - `test/e2e/publish-browse.spec.js` runs its tests in order, each building on the one before. Run that file as a
    whole, not one of its tests alone.
- Component tests render a page's container in jsdom with Testing Library, against the real data layer on
  fake-indexeddb, and mock the API with MSW (`client/test/component/server.js`); a request no test declared fails the
  test. The data-layer and sync-service tests (`client/test/unit/data/`, `client/test/unit/sync/`) run in the `data`
  project, also on fake-indexeddb.
- What only a phone has, such as the on-screen keyboard, is tested in Safari on an iPhone simulator and in Chrome on an
  Android emulator, on GitHub's machines and on demand ([test/phone/README.md](test/phone/README.md)). Run them before a
  release.
- Every end-to-end test fails on a console error or warning, or an uncaught page error (`test/e2e/fixtures.js`). A
  known one is allowed per test with `test.use({ allowConsole: [{ pattern, issue }] })`, linking its issue.
- `test/e2e/z-a11y.spec.js` runs axe (WCAG 2.2 AA) on each core page and pins the violations known today, each linked
  to its issue, so a new violation and a fixed one both fail it.
- Tests named `#<issue>: …` and marked `it.fails` or `test.fail()` are **expected to fail**: they describe the fix for an
  open bug or security issue. When the fix lands they turn red, and the fix flips them.

## AI agents: switching Codex on or off
Claude Code follows [CLAUDE.md](CLAUDE.md) and hands bounded work to the OpenAI Codex CLI through the `codex` skill. To
make it use Claude subagents instead, for example to save Codex quota:

1. In Claude Code, run `/skills` and highlight `codex`.
2. Press Space until it says `off`, then Esc to save. Do the same to turn it back `on`.
3. Start a new session, so that the change is sure to apply.

The setting is saved in `.claude/settings.local.json`, which isn't in git, so each machine has its own. With Codex on,
Claude still falls back to subagents when Codex runs out of quota.

## Project docs
- [docs/PRODUCT.md](docs/PRODUCT.md): what the product is for
- [docs/ROADMAP.md](docs/ROADMAP.md): milestones
- [docs/STATUS.md](docs/STATUS.md): the current milestone and its epic (live progress is on GitHub)
- [docs/LOG.md](docs/LOG.md): project history through M4a (frozen; later milestones live in their epics)
- [docs/spec/](docs/spec/README.md): what the app does, by area
- [docs/RUNBOOK.md](docs/RUNBOOK.md): what to do when something happens in production
- [docs/decisions/](docs/decisions/README.md): architecture decision records

## License
[MIT](LICENSE)
