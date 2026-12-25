# B7 · Client performance, measured

The app is light and quick for a new or signed-in user: about 210 kB of compressed JavaScript at the start, no web
fonts, correct caching and compression, stable memory. It gets slow in places that grow with the data on the device:
a guest with history pays seconds at every start and on every edit, and moving 3 years of data to or from an account
takes one to two minutes, partly with reads blocked. A guest on a slow server also waits for a session answer that
the app doesn't use.

## Method
- Production build of `0f023c5`, Playwright Chromium. **Phone** (main case): 390x844, DPR 3, touch, CPU throttled 4x.
  **Desktop**: 1366x800, no throttling. Server and in-memory MongoDB on the same machine, shared with two other agents
  (4 cores, load average 0.5 to 2.9). Trust the comparisons and counts more than the absolute times.
- Medians of 5 to 7 runs, `[min-max]`. Sync runs are single runs (two or three for the push).
- Data, written straight into IndexedDB: **empty** (starter, 8 targets); **1y** and **3y**: 15 targets with 3 metrics,
  10 entries a day, 1 to 5 lines each, a level on each, a note on every ninth (3,650 and 10,950 entries, 4 and 8 MB).
  **Guest** data keeps one outbox row per record, as the app does; **clean** has an empty outbox (as after a sync).
- Slow 4G is Chrome's emulation (150 ms added per request, 1.6 Mbit/s down): optimistic compared with a real network.
- A/B figures come from throwaway builds with a small change, made in a copy of the repo.

## Measurements

### First visit (cold cache), lands on the start page
| | Phone, slow 4G | Desktop, no network limit |
|---|---|---|
| FCP and LCP | 2404 ms [2348-2768] | 280 ms [272-340] |
| Buttons usable | 2693 ms | 297 ms |
| CLS / TBT | 0.000 / 0 ms | 0.000 / 0 ms |
| Main-thread time / script | 856 / 395 ms | 225 / 100 ms |
| Requests / transferred (without the service worker's own) | 24 / 229 kB | 24 / 252 kB |
| "Continue as guest" to Tracker (one run) | 532 ms | 178 ms |

Waterfall on the phone: HTML, then `appearance.js`, 8 scripts and 2 stylesheets in parallel (last one done at 1.6 s,
`react` 81 kB is the longest), `get-session` at 2.0 to 2.2 s, first paint at 2.4 s, then the lazy pages from cache.

### Opening the Tracker again (service worker active)
| Phone | empty | 1y guest | 3y guest | 3y clean |
|---|---|---|---|---|
| FCP ms | 600 [528-952] | 1224 [1072-1344] | 2768 [2420-3284] | 544 [460-760] |
| Cells shown ms | 755 [720-1243] | 1579 [1340-1694] | 3039 [2707-3643] | 859 [758-1214] |
| Main-thread ms | 724 | 1830 | 3541 [3274-4140] | 846 |
| TBT ms | 24 | 82 | 57 | 80 |
| CLS | 0.000 (max 0.078) | 0.078 | 0.078 | 0.000 |
| IndexedDB rows read | 22 | 18,462 | 51,386 | 212 |

| Desktop | empty | 1y guest | 3y guest | 3y clean |
|---|---|---|---|---|
| FCP ms | 152 | 456 | 1208 [1044-1640] | 204 |
| Cells shown ms | 197 | 524 | 1305 [1155-1664] | 271 |

### Scrolling 200 frames (25 px each, about 49 days into the past)
| | frame p95 | frames over 33 ms (of 200) | long tasks | script | layouts |
|---|---|---|---|---|---|
| Phone, empty (72 cells) | 17 ms | 1 [0-2] | 0 | 1533 ms | 44 |
| Phone, 3y clean (135 cells) | 50 ms [50-67] | 32 [20-35] | 13 [1-23] | 3092 ms | 44 |
| Desktop, 3y clean (195 cells) | 17 ms | 0 | 0 | 772 ms | 28 |

### One action each (phone; 3y)
| Action | time to paint | main-thread ms, clean / guest | rows read, clean / guest | components rendered |
|---|---|---|---|---|
| Tap a cell (quick bar shows) | 117 ms (INP 88) | 185 / 208 | 2 / 2 | 432 (270 pills) |
| Open Level in the quick bar | INP 16 | 74 / 81 | 0 / 0 | 222 (135 pills) |
| Set a level (one write) | 126-213 ms | 154 / **805** | 225 / **38,729** | 672 (405 pills) |
| Tap Edit (modal shows) | 91-111 ms | 127 / 159 | 4 / 4 | 236 |
| Type 12 characters, one autosave | keys: INP 32-40 | 323 / **1113** | 226 / **44,014** | 908 (135 pills) |
| Done (modal closes) | INP 56-64 | 275 / 316 | 3 / 3 | 332 |

On the desktop (clean): tap a cell 59 ms, open the modal 52 ms, set a level 77 ms of main-thread time, typing 172 ms.

One write causes: 6 React commits (the whole grid rendered 3 times), and in IndexedDB `entries.getAll` 2 (the grid's
range and the quick bar's day), `entries.get` 1, `meta.get` 4, `meta.put`, `entries.put`, `outbox.put` 1 each,
`outbox.count` 2 and `outbox.openCursor` 2 (B7-02). Typing renders only the modal until the autosave writes.
Some runs reported a "click" event of 1 to 3.8 s. Those entries were presented only at the next tap, and the paint
timed directly was 126-213 ms, so they are treated as an effect of headless Chromium.

### Statistics page, opened from the Tracker
| | empty | 1y | 3y clean | 3y clean, desktop |
|---|---|---|---|---|
| Charts shown | 80 ms | 298 ms | 617 ms [469-725] | 154 ms |
| Longest task | 0 | 60 ms | 128 ms | 0 |

### Moving 3 years between a device and an account (phone)
| | wall time | main-thread time | requests | wire up / down |
|---|---|---|---|---|
| First sign-in of a 3y guest (push) | 110-144 s | 48-87 s | 110 | 5.2 MB / 0.48 MB |
| New device logs in (pull) | 58 s | 34 s | 22 | 5 kB / 0.35 MB |

The median request took 0.17 to 0.27 s in the push and 58 ms in the pull; the rest is work on the device.

### Memory while scrolling (3y clean)
JS heap after forced GC: 5.6 MB at the start, 28 and 31 MB after 490 and 980 days back, 8 MB past the end of the data,
31 MB after scrolling forward again. Columns stay at 9, DOM nodes 870 to 1640, listeners level off near 850.

### Bundle and precache
| Initial file | raw | gzip | unused at start |
|---|---|---|---|
| `react` (React, DOM, router) | 256 kB | 80 kB | 73% |
| `index` (app) | 102 kB | 35 kB | 79% |
| `dexie` | 99 kB | 31 kB | 57% |
| `zod` | 92 kB | 26 kB | 72% |
| `shared` | 48 kB | 17 kB | 55% |
| `auth` (Better Auth) | 30 kB | 11 kB | 65% |
| `query` (TanStack) | 26 kB | 8 kB | 92% |
| CSS (2 files) | 48 kB | 10 kB | not measured |

Precache: 39 entries, 0.99 MB raw, about 0.48 MB compressed, of which 234 kB are PNG icons. No font files.

## Findings

### B7-01 · Every app start rewrites the whole outbox, and a guest's first paint waits for it
**Medium · Reproduced · S**

A guest never syncs, so the outbox holds one row for every record ever written. At each start `clearRejectedMarks`
runs `db.outbox.toCollection().modify(...)`, which reads and puts back every row, although a guest never has a refused
one: 10,952 `outbox.get` and 10,952 `outbox.put` per start with 3 years of data. The start's `ensureStarter` write
covers all tables, so it waits for that transaction, and the `meta` reads that the first render needs wait behind it.
Without throttling, the transaction log shows: outbox write from 52 to 1149 ms, `meta` reads done at 1155 ms, first
paint at 1192 ms.

- Evidence: `client/src/data/sync-store.ts:66-70`, `client/src/sync/sync-service.ts:118` (called for guests too),
  `client/src/containers/app/app.container.tsx:23-26` (`ensureStarter` and `startSync`).
- Cost: phone FCP 544 ms (clean) to 2768 ms (guest), desktop 204 to 1208 ms; about 0.7 s on the phone at 1 year.
- A/B (phone, 3y guest): filtering before `modify` took FCP from 2576 to 1044 ms and main-thread time from 3455 to
  1843 ms. The filter still walks every row; an indexed flag, or skipping the step in guest mode, would reach the
  clean figure of about 550 ms.
- Fix: don't run it in guest mode, and don't write rows without the mark.

### B7-02 · Every write scans the whole outbox twice to count refused changes
**Medium · Reproduced · S**

`countRejected` is `outbox.filter(...).count()`, a cursor over every row, and it runs as a live query in two places at
once: `UpdateCheck` (on every page) and the Tracker's sync status. Each outbox write re-runs both. For a 3y guest one
level change reads 38,729 rows instead of 225 and takes 805 ms of main-thread time instead of 154 ms; one autosave of
the note takes 1113 ms instead of 323 ms. The same scan dominates the rows read during a large push (1.28 million
rows; 67,000 without it, and main-thread time fell from 66 to 48 s).

- Evidence: `client/src/data/meta.ts:76-77`, `client/src/sync/sync-service.ts:73-75`,
  `client/src/containers/app-update/update-check.tsx:9`,
  `client/src/containers/tracker/components/sync-status/sync-status.container.tsx:11`.
- Gain: about 0.65 s of main-thread time per edit at 3 years; at the start, main-thread time fell from 1843 to
  1156 ms on top of B7-01's change (FCP unchanged).
- Fix: index the mark (a number, since IndexedDB can't index booleans) and count through the index, or don't count in
  guest mode.

### B7-03 · A returning guest waits for the server's session answer before seeing the data
**Medium · Reproduced · S**

The start guard shows a spinner while `isLoading`, and `isLoading` ends only when `getSession` answers or after 3 s.
A guest's choice holds whatever the answer is, yet the guest waits for it. This happens on a slow connection and, on
the deployed app, whenever the server starts cold (scale to zero). Phone, empty guest, service worker active:

| Network | offline | no delay | +150 ms | +560 ms | +2 s | +10 s |
|---|---|---|---|---|---|---|
| Cells shown, ms | 815 | 850 | 1404 | 1504 | 2979 | 3886 |

- Evidence: `client/src/containers/guards/require-start.tsx:16`, `client/src/contexts/auth.tsx:178-184` and `367-390`
  (the guest branch ignores the session).
- The signed-in case waits the same way although the data is on the device. The 3 s limit and its comment show that
  the wait is meant, to avoid a flash of signed-out screens; for a guest there is nothing to flash. A-16 and the
  local-first goal speak for showing the data at once.
- Fix: read the mode first; for `guest`, end loading at once and let the lookup run on. For `account` with an owner on
  the device, consider the same (not tried).

### B7-04 · A new device takes a minute to receive 3 years of data, with reads blocked most of that time
**Medium · Reproduced · M**

`applyResponse` applies up to 500 records in one read-write transaction over all tables, one record at a time
(`outbox.get`, `table.get`, `outbox.delete`, `table.put`, each awaited). Each page takes 2 to 3.6 s on the phone
although the server answers in about 60 ms. A read of `entries` probed every 100 ms waited a median of 2.3 s (worst
3.6 s), so the Tracker can hardly update meanwhile. Records arrive in revision order, usually oldest first, so the
recent days come last. The sync status says "All changes synced" during it, since nothing is unsent.

- Evidence: `client/src/data/sync-store.ts:88-135` (transaction and loop), `151-198` (`applyPulledChange`).
  The profile's own time is in IndexedDB calls and in Dexie's per-key change tracking; validation is not the cost.
- A/B with a prototype (`bulkGet` outbox and records, `bulkDelete`, `bulkPut`; pull into an empty device only):
  58 s to **10 s**, main-thread time 34 to 8 s, median read wait 2.3 s to 0.18 s.
- Fix: apply each page with bulk operations, keeping the rules of `applyPulledChange`.

### B7-05 · The first sign-in of a guest with history blocks reads for 13 seconds, then pushes for minutes
**Medium · Reproduced · M**

Before the first request, the device queues every record and then builds all changes: `changesIn` reads the outbox and
then each record with its own `get`, inside one read-write transaction over all tables. With 3 years, the first request
left after 12.5 to 17.5 s, and a probed read waited 13.4 s, so no page could show data. The push then sends 110 batches
of 100, one after the other, each followed by another per-record transaction (later read waits of 1.5 to 3 s):
110 to 144 s in all, on a server with no network delay. It happens once per device, but at the moment a guest decides
to trust the app with an account. Closing the tab only delays it.

- Evidence: `client/src/data/sync-store.ts:31-59` (`pendingChanges`, `changesIn`),
  `client/src/data/local-data.ts` (`enqueueAll`), `client/src/sync/sync-service.ts:355-359` (`push`).
- How checked: registered a new account from a 3y guest profile through the UI.
- Fix: `bulkGet` per type and a read-only transaction for building the changes, build one batch at a time, and the
  bulk apply of B7-04. B7-02 removes about a quarter of the main-thread time. Gain of the rest not measured.

### B7-06 · Any change of the Tracker's state renders every cell again, and scrolling with data drops frames
**Medium · Reproduced · S**

`Day` and `Pill` are not memoised. A scroll updates the middle and visible columns, a selection or a quick-bar view
changes the page's state, and each time all cells render: 31,860 pill renders over 200 frames of scrolling (135 cells),
405 for one level change. On the phone with data, 32 of 200 frames took over 33 ms (empty: 1).

- Evidence: `client/src/containers/tracker/tracker.page.tsx:172` (`dates.map`),
  `components/day/day.tsx:77` (`getRecoveryLevel` makes a new object per cell), `components/pill/pill.tsx:50`.
- Profile (scroll): pill and day rendering and the DOM updates are the largest share; `cellName` 245 ms and
  `getRecoveryLevel` 182 ms of 3.7 s; layout forced by `keepMiddle` 271 ms (`tracker-table.tsx:74-105`).
- A/B with `memo(Day)` and `memo(Pill)` comparing everything but the focus callback: script 3534 to 1852 ms, frame p95
  67 to 33 ms, frames over 33 ms 38 to 15, long tasks 24 to 5 (same session, so compare with these, not the table).
- Fix: memoise both (ADR 0031 allows it when profiling shows a need), keeping their props stable.

### B7-07 · The header appears late and pushes the page down
**Low · Reproduced · S**

The header renders only once the mode is known, and its height isn't reserved, so `main` moves down by 66 px:
CLS 0.078 on the phone and 0.048 on the desktop, in most loads with data. The planned Lighthouse limit is 0.1 (#413).

- Evidence: `client/src/containers/app/app.container.tsx` (`AppHeader` returns `null`).
- Fix: keep the header's box while the mode loads.

### B7-08 · About 8 to 25 kB of the initial JavaScript and 100 kB of the precache could go
**Low · Read only (sizes measured, savings estimated) · S to M**

- TanStack Query (8 kB gzipped) is used only by the lazy Protocols pages (`useInfiniteQuery`, `useMutation`), but its
  provider is at the root (`client/src/index.tsx`). Moving it there saves about 4% of the initial JavaScript.
- Zod (26 kB gzipped) is needed at the start for the shared schemas. `zod/mini` might save 15 to 20 kB, but means
  rewriting the schemas the server uses too; probably not worth it now.
- The eight target icons are 512x512 PNGs (130 kB together) shown at under 100 px. At 192 px or as SVG, like the
  female set, the precache would be about 20% smaller (`client/src/assets/icons/target/`).

## Checked and sound
- Hashed assets: `immutable` for a year; HTML, `sw.js` and the rest `no-cache` with `ETag`; brotli on text and on the
  sync API (5 MB of records to 0.35 MB); PNGs sent uncompressed, as they should be.
- Lazy pages work: none of their code runs at the start beyond preloading; no web fonts.
- The Tracker's reads are bounded by the days drawn (B7-01 and B7-02 aside): tracker open and edits with 3 years of
  synced data cost about the same as with an empty device.
- Opening and typing in the Entry modal is responsive (keys 32-40 ms); one write per pause in typing.
- Statistics stays under 0.65 s on the throttled phone with 3 years (it reads all 10,950 entries, as S-3 needs).
- No memory or DOM growth over 2,000 frames of scrolling.

## Not checked
- No real phone, no Safari or Firefox, no deployed preview, no real network or Cloud Run cold start.
- Lighthouse itself (#413 adds it). The budget script of #417 wasn't run here.
- The Protocols, Settings and Account pages, the public library, and a 30-target protocol.
- Touch flings with momentum: scrolling was driven frame by frame, which leaves out the compositor's own behaviour.
- Memory over a long session of editing or repeated modal opening.
- Accounts with a large unsent backlog after a long time offline (B7-01 and B7-02 should apply to them too).
