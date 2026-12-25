# B8 · Test quality

The suite is strong: of 136 deliberate breakages, 113 failed a test, and there are no skipped or expected-fail tests
and no tests without an assertion. The gaps that matter are a few concurrency guards in sync and auth that can be
removed with every Vitest test still passing, and one CI flake that is still open, with a known root cause. Of the 7
failed `test` jobs on `main`, 6 have causes that are fixed or mostly fixed.

## Findings

### B8-01 · API tests that move `Date.now` make Mongoose treat the connection as down, so they stall or fail
**Medium · Reproduced · S**

Mongoose reports a connection as `disconnected` when `Date.now()` is more than two heartbeats (20 s) past the last
one. Tests that spy on `Date.now` and move it ahead (`test/api/sync.test.js:293`, `:653`, `:1626` onwards,
`test/api/account-limits.test.js:242`) trigger this. The next transaction then waits for the next heartbeat (up to
10 s) under Mongoose's 10 s buffer timeout. When the heartbeat loses that race, the request fails.

- This is the CI failure of 2026-12-23 (run 51386081516): `a retried push of a clamped stamp is ignored` took
  10138 ms and `body.accepted` was undefined. It has not been fixed.
- Locally, each full run of `sync.test.js` has two tests taking 3 to 9 s that take about 0.3 s when run alone. The
  MongoDB driver log shows nothing sent between the epoch read and the next heartbeat.
- A test that connects, waits for one heartbeat and moves `Date.now` 70 s ahead reads `readyState` 0, and
  `startSession()` takes 9.0 to 9.5 s.
- Connecting with `{ heartbeatFrequencyMS: 3_600_000 }` in `useDatabase()` (`test/api/helpers.js:73`) removed both
  stalls: the file went from 32 s to 18 s, 156 tests passing.

Fix: that option in `useDatabase()`, with a comment saying why.

### B8-02 · No test fails when a pull stops reading all collections from one snapshot
**Low (lowered from medium in the review: the code is right today, only its guard is untested) · Reproduced · S**

`pull` merges four collections by revision inside one session (`server/sync/sync.ts:262-270`). I removed
`{ session }` from that `find`: all 425 API tests still passed. A push that lands between two of the reads can then
be half seen: the pulling device gets the later revision, moves its cursor past the earlier one and never receives
it. The current code is correct; only the guard is untested.

Checked with a throwaway test that runs a second push (one protocol, one entry) between the protocol read and the
entry read, then pulls again. It passes on the current code. Without the session the protocol is never delivered.

Fix: add that test: spy on `EntryRecord.collection.find`, push before its first `toArray()`, assert that two pulls
deliver both records.

### B8-03 · Five guards in client sync and auth can be removed with all client tests passing
**Low (lowered from medium in the review: the code is right today, only its guard is untested) · Reproduced · S each**

Each was broken on its own, then batched and confirmed against the whole `unit`, `data` and `component` projects
(1393 tests pass).

| Code | Breakage that survives | Bug it would let in |
|---|---|---|
| `client/src/data/sync-store.ts:88` | `markRejected` ignores the stamp | An edit saved while a refused push is in flight is marked refused too, and is not sent until the next start |
| `client/src/contexts/auth.tsx` `leaveGuest` | drop the `getMode() === "guest"` check | "Leave guest mode" ends a session that another tab has just logged in to |
| `client/src/contexts/auth.tsx` `signOut` | `syncNow()` without `withHeld` | An entry open in another tab is not sent before Log out; the user is asked to lose it |
| `client/src/sync/entry-locks.ts:28-29` | releasing one hold drops all holds of the entry | An entry still being edited is sent (M-29) |
| `client/src/sync/sync-service.ts` `namedChanges` | drop `Number(index) < count` | A 400 naming an index outside the batch is resent without end |

Fix: one test per row. `signOut` needs a held entry with an unsent change at Log out; `markRejected` needs an edit
made before the 400 is answered.

### B8-04 · Some input and date rules have no test that would notice them going
**Low · Reproduced · S**

Same method. The first and last survive all 1925 tests, the middle two all client tests.

- `shared/src/sync.ts` `LocalDate`: accepting any `dddd-dd-dd`, such as `2026-02-30` or month 13, passes. No test
  sends an impossible date to the server or to the data layer.
- `client/src/containers/entry-modal/entry-modal.utils.ts:111`: without the lower clamp a typed `-5` would be kept
  and then refused by the schema at save. No test types a negative value.
- `client/src/utils/date.ts:32-34`: `Math.floor` for `Math.round` passes. The "where the clocks change" test
  (`client/test/unit/statistics.utils.test.js:290`) covers only the 25-hour day. With floor, a span over the 23-hour
  day is a day short, so in Warsaw a streak last extended on 2027-03-27 would still show as current on 2027-03-29.
- `server/sync/sync.ts` `push`: removing the reset of `accepted` and `ignored` at the top of the transaction passes,
  so no test makes a push transaction run twice and checks its answer.

Fix: a case each for an impossible date, a negative number, the spring change and a retried push.

### B8-05 · One component test fails in every time zone west of UTC
**Low · Reproduced · S**

`client/test/component/protocol-preview.test.jsx:20` publishes at `2024-05-01T00:00:00.000Z` and line 59 expects
`Wed May 01 2024`. The page shows the local date, so `TZ=America/Santiago` renders `Tue Apr 30 2024` and the test
fails (twice out of two). CI runs in UTC and does not see it. It was the only failure of the client and shared tests
under shifted clocks and zones.

Fix: publish at noon UTC.

### B8-06 · Component tests treat 60 event-loop turns as "the data has loaded"
**Low · Read only · M**

`settleIo` is `flushIo(60)` (`client/test/component/entry-support.js:46`, `client/test/unit/support/async.ts:6`).
The quick bar's `setup` uses it before pressing buttons (`client/test/component/quick-bar.test.jsx:47-55`), and
`Done` ignores a press until the entry has been read. A loaded runner that needs more turns loses the press. That is
how two CI runs failed on 2026-12-24 (`Level` and `Input` were also disabled then; they no longer are). `Done`
still is, so `Q-11, M-17: a later quick action ends Done's toast` can fail the same way. Locally the component tests
pass even with 10 turns, so I could not reproduce it. The same helper backs "nothing happened" assertions, which
would pass vacuously when the work is slower than the wait.

Fix: wait for the state itself (`Done` enabled) in `setup`; keep `flushIo` for absence checks only.

### B8-07 · About a quarter of test titles carry no authority
**Low · Read only · M**

`.claude/rules/tests.md` asks each title to start with a spec ID, issue or ADR. A script over the test files found
422 of 1581 parsed titles with none in the title or an enclosing `describe`, for example all of
`shared/test/hlc.test.ts` and `test/api/contract.test.js`, and 44 of 70 parsed in `test/api/sync.test.js`. The
parser is approximate (`it.each` and built titles are partly missed). The `test-guard` job does not check this.

Fix: either title the `describe` blocks, or narrow the rule to tests added from now on.

## CI failures on `main` (last 100 runs: 8 failures, 7 in `test`)

| Run | Failing test | Cause | State |
|---|---|---|---|
| 51386081516 | API: retried push of a clamped stamp | B8-01 | open |
| 51399652593 | `auth.test.jsx` "#222, #36: Log out with the device cleared…" | `findByText` kept an element of a page that restarts | fixed, #415 |
| 51625296349 | `quick-bar.test.jsx` Q-11, M-17 toast | press before the entry was read (B8-06) | partly open |
| 51626759785 | `quick-bar.test.jsx`, three Q-11 and ADR 0034 tests | the same | product no longer disables those buttons |
| 51690358129, 51703206610 | `dialogs.test.jsx` "A-22: Back closes only the dialog" | history read before the app left the dialog's steps | fixed, #415 |
| 51707346692 | 2 unhandled `window is not defined`, all tests passed | quick bar timer outlived the test environment | fixed, #415 |

The 8th failure was the `image` job: the first sign-up hung for 300 s, the known #356.

## Checked and sound

- Caught by a test: cursor resets, paging limits, clamped-stamp memory, storage limit accounting, owner locking and
  every step of account deletion, Better Auth hooks and rate limits, Origin check, proxy trust, library limits and
  paging, log redaction, the HLC, most record schemas, outbox and pull rules, restore handling, sync triggers, most
  of `auth.tsx`, statistics, recovery tails and copy, move and Undo of entries.
- No `skip`, `only`, `todo` or expected-fail tests; no test without an assertion (the 7 candidates assert in helpers).
- Shifted clocks: the API tests passed across a new year in Kiritimati; the client and shared tests, run across
  midnight (UTC), at a month end (Auckland) and at a clock change (Santiago), failed only as in B8-05.
- The other survivors are equivalent to the original code or too contrived to matter (among them the long-press move
  tolerance, which no test covers).
- Slowest files: `sync.test.js` (31 s, much of it B8-01) and `auth.test.jsx` (22 s, real 3 to 5 s timeouts).
- A graceful-shutdown breakage passes Vitest, but `scripts/image-smoke.mjs` checks SIGTERM in the `image` job.
- No e2e failure in the 100 runs. `sync-conflicts.spec.js` picks a zone around noon to keep midnight away.

## Not checked

- Mutations were not run against the Playwright suite, so a survivor may be caught there (unlikely for those in
  B8-02 and B8-03, which depend on timing between tabs or requests).
- `@vitest/coverage` is not installed, so there is no coverage figure.
- The e2e suite was not run again, nor with a shifted clock; its fixed `waitForTimeout` waits were not stress-tested.
- Order dependence was not tested by shuffling; only the B8-01 interaction came up.
- The `.claude` hook tests, the backup scripts and the CSS were outside the mutations.
