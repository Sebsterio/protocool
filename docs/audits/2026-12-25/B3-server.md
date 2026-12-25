# B3 · Server, API and database

The data path is sound: every query uses an index, transactions retry correctly, and concurrent pushes keep the storage
counter exact. The weak spot is time. The server sets no limit on how long it waits for MongoDB, so a stalled database
turns into requests that hang without an answer or an error. The cause of #356 is still not found, but such a stall
reproduces all its symptoms, and the readiness check of e945a05 doesn't protect against it.

## Findings

### B3-01 · Waiting for MongoDB's answer has no time limit, so a stalled database makes requests hang
**Medium · Reproduced · S (known issue #356 is one case; the general problem is new)**

`server/server.ts:21` connects with the driver's defaults: `socketTimeoutMS` 0 (none), `waitQueueTimeoutMS` 0 (none) and
`serverSelectionTimeoutMS` 30 s. The client gives up a sync after 30 s and Cloud Run cuts a request at 60 s
(`.github/workflows/release.yml:123`), so the server's own error usually comes too late.

Measured with the real server and MongoDB 8.0.38:

| MongoDB | What a request got |
|---|---|
| Process frozen (SIGSTOP) | 500 after 65 to 70 s |
| Process killed | 500 after 30 s |
| All open connections go silent, new ones work | 200, but after 37 to 39 s |
| Only the pooled connections go silent, the monitor's work | nothing; still waiting at 100 s, when the test stopped |
| Accepts commands, but never confirms writes | nothing; still waiting at 300 s |

Rows 3 and 4 used a TCP proxy that keeps acknowledging packets. On a real network, TCP keepalive could end row 4
earlier. Whether idle connections go silent like this between Cloud Run and Atlas was not tested.

Fix: an overall limit per request (a 503 before the client gives up at 30 s), and `serverSelectionTimeoutMS` and
`socketTimeoutMS` on `connect`, so that the connection is given up too. A 503 then means that the result is unknown: a sign-up may still have gone
through. The two timeouts alone aren't enough: with 5 s
and 10 s, row 4 became a logged 500 after 20 s, but row 5 only after 40 s (the driver tries a write twice), and commits
are retried for up to 120 s. A socket timeout also applies to index builds, so a release that adds an index to a large
collection needs a thought.

### B3-02 · A sync can use up the session's daily renewal without renewing the cookie, so an active user is signed out
**Medium · Reproduced · S**

Better Auth renews a session once a day, in the database and in the cookie. `sessionUser` (`server/auth.ts:244`) runs
that renewal on every sync, but drops the `Set-Cookie` that comes with it. The browser's cookie keeps its old end date.
`/get-session` could renew it, but isn't due again for a day, and the client asks it only at certain moments, such as a
page load. So an app that stays open and syncs every minute loses its cookie 7 days after the last renewal through
`/get-session`. The next sync gets a 401 and stops, and the user has to log in again. ADR 0024 says that a session "is
refreshed once a day while in use".

Checked: with a session made 2 days old, `POST /api/sync` moved the database's end date to 7 days ahead and sent no
cookie. `/get-session` after it sent none either. Without the sync before it, `/get-session` did send one. The 7-day
wait itself was not run.

Fix: call `getSession` with `returnHeaders: true` and copy its `Set-Cookie` to the answer. Only turning the renewal off
for our endpoints (`disableRefresh`) isn't enough: then the open app's session ends in the database too. A sync answer
that arrives late must not overwrite the cookie of a log-in made meanwhile (the same kind of race as #345, whose fix
stops only session lookups), so a log-in has to stop a running sync first.

### B3-03 · Normal cold starts are logged as errors, which triggers the error alert
**Low (lowered from medium in the review: the alert emails don't arrive today, so the effect is noise) · Reproduced
locally, the Cloud Run part read only · S**

The server listens before it has connected to MongoDB. The startup probe asks `/api/health` every second from the start
(`release.yml:127`), and a 503 is logged at error level with a stack trace (`server/app.ts:133`;
`server/routes/health.ts:30`). The production alert matches `severity>=ERROR` (`scripts/setup-gcp.sh:380`), at most one
email an hour. With scale to zero, many cold starts would raise it, and a real error in that hour sends no email of its
own. ADR 0009 says that no email came in the user's test, so today the effect is mostly noise in Error Reporting.

Checked: a restart on an existing local database was healthy after 0.6 s, and the one early probe left one ERROR line.
Atlas takes longer to connect to. The production logs were not read.

Fix: log a 503 from `/api/health` as info until the server has been healthy once, and as a warning or error after that.

### B3-04 · A push sends two database commands per change, against a limit of 100 a second on the free tier
**Low · Commands counted, the Atlas limit read only · M**

`push` reads and writes each record by itself, one after the other (`server/sync/sync.ts:158` and `:218`). A push of 100
changes took 215 commands, and one of a single change 13. Atlas limits a free cluster to [100 operations a
second](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations.md) and then pauses its connections for a
second at a time. If each command counts as one operation, a full push takes at least 2 s there. A first upload of three
years (11,000 entries, 110 pushes) takes about 4 minutes and slows down everyone else meanwhile. The same happens after
a restore, when every device sends everything again (#338).

Fix: read the batch's records with one `find` per type (`id: { $in }`), and write them with one `bulkWrite` per type.

### B3-05 · One page of the public library can be 3 MB, and a burst of them nearly fills the server's memory
**Counted as B2-01 · Reproduced with the largest valid protocols · M**

`GET /api/library` returns whole protocols, up to 21 (`shared/src/endpoints.ts:37`). It needs no session and has no rate
limit. With 21 protocols of the largest valid size, which three accounts can publish in a day, a page was 2,985,487
bytes before compression. 80 requests at once (Cloud Run's `--concurrency=80`) took 3.4 to 4.0 s, and the server's peak
memory was 492 MB of the 512 MB it gets. It wasn't run with that limit, so a crash is not proven. A page of ordinary
protocols is about 75 kB.

Fix: stop a page at a number of bytes, as the pull does, or list without the targets and load one protocol at a time.

The same finding as [B2-01](B2-security-and-privacy.md), reached independently.

### B3-06 · A brief database error at the first write of a sign-up answers "Failed to create user" instead of trying
again
**Low · Reproduced · S to report upstream, M to work around**

Better Auth catches every error of the user insert inside its transaction and throws its own 422
(`node_modules/better-auth/dist/api/routes/sign-up.mjs`, around `createUser`). The driver then no longer sees that the
error was transient, and doesn't retry. The same error at the next insert is retried and the sign-up succeeds. A change
of primary, which Atlas does for maintenance, can cause it. Trying again by hand works.

Checked with a failpoint that fails one insert with the `TransientTransactionError` label: 422 for `user`, 200 for
`account`. The same errors in a push, its commit included, were all retried and answered 200.

### B3-07 · When the free database is full, every write fails with a plain 500, and nothing warns before that
**Low · Answer simulated, Atlas's behaviour read only · S**

Atlas counts uncompressed data and indexes towards 0.5 GB. With 20 MB per account (ADR 0038), about 25 full accounts
fill it. A write that Atlas refuses gives a 500 with "Something went wrong", for sign-ups and syncs alike. No document
or script mentions a warning before that point.

Checked by failing one write with code 8000, which is assumed to be Atlas's code for this.

Fix: set Atlas's own "Logical Size" alert, which free clusters have, at about 70%, and note it with the other alerts.

### B3-08 · Failed Better Auth index builds are printed as plain text, outside the app's log
**Low · Reproduced · S**

The MongoDB adapter uses Better Auth's global logger, not the one set in `server/auth.ts`. So a message such as "Could
not create the MongoDB index user_email_uidx" goes out as coloured text with the raw error, without a severity and
without the rules of `server/logger.ts`. If the unique index on emails can't be built, the app's own log only says that
indexes "aren't there yet", without naming one.

Fix: name the missing indexes in the message of `server/indexes.ts`.

## #356: the sign-up that hung for 300 s

**Root cause: not found. One plausible mechanism: reproduced on purpose, not seen to happen by itself.**

- **The CI log** shows a sign-up that was still waiting after 300,742 ms, and no error or warning.
- **Lock waits and transaction retries don't fit.** MongoDB ends a transaction after 60 s and the driver stops retrying
  after 120 s. Both would have left an error or an answer well before 300 s.
- **What fits is a wait that has no limit.** Every write waits until MongoDB confirms it (`w: majority`, no time limit).
  When MongoDB's journal thread was paused with a failpoint, the sign-up hung at its first write, the rate-limit row. It
  ended after 300,535 ms with the same log line as in CI ("request aborted", no status, no error). A ping still worked,
  so the health check of that time would have passed.
- **What could stall the writes in CI is unknown:** a MongoDB bug or a stuck disk are guesses. A hang of the commit
  (`hangBeforeCommitingTxn`) looks the same from outside, though that one was only watched for 15 s.
- **Without a failpoint it never happened:** 308 first sign-ups, each on a new MongoDB process (the earlier 401 tries
  shared one), and 323 in one process with four at a time. The slowest took 1.6 s. Six failpoints that hold index builds
  at different steps didn't block a sign-up either, but only two of them visibly held a build.
- **The readiness check (e945a05) doesn't cover this mechanism.** With writes stalled from the start, the server gave up
  on the indexes after 5 s, reported healthy after 6.1 s, and the sign-up hung (stopped after 20 s).

What bounds the damage: the time limits of B3-01, which turned the same stall into a logged 500 after 40 s. If it
happens again in CI, the `currentOp` output that `scripts/image-smoke.mjs` now prints will tell: a waiting `insert` or
`commitTransaction` without a lock wait points to this mechanism.

## Checked and sound
- **Queries:** profiled with 109,500 entries in 10 accounts and 5,000 library protocols. Sync, library, publishing,
  sign-in, sign-up and deletion all use an index and read only what they return. The one full scan is the making of a
  new epoch after a restore (58 ms).
- **Concurrent pushes to one account:** 2, 5 and 10 of 100 changes and 30 of 5, all 200, with the byte counter equal to
  the sum of the records. They wait for each other: the last of 10 took 3 s.
- **Deleting a full account** (45,000 records): 0.6 s with a 256 MB database cache.
- **Pulls:** 11,050 changes came in 23 pages, 1.5 s in all.
- **SIGTERM:** exit code 0 within 35 ms when idle, also after the database had died and while its writes were stalled.
- **Reconnect:** after a frozen MongoDB resumed, the next sync answered in 61 ms.
- **Caching:** `max-age=60` and an ETag on the library, 304 on revalidation, `no-store` on errors.
- **Contract:** wrong queries and unknown paths answer in the error format, naming the fields.
- **Logs:** a database error behind a Better Auth error is logged with its code and its cause.

## Not checked
- Atlas and Cloud Run themselves: throttling, the real behaviour of idle connections, memory limits, cold-start times.
- A MongoDB that was killed and then started again, and a real change of primary (the test database has one node).
- `scripts/smoke.mjs` and `scripts/image-smoke.mjs` were read, not run (no Docker).
- Security questions, which belong to another agent.

