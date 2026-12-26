# 0020. Sync: our own per-record sync

- Date: 2026-12-03
- Status: Accepted, amended 2026-12-24, 2026-12-25 and 2026-12-26 (see the amendments). Superseded in part by [0032](0032-entry-model.md): the wire format's record names, and the shapes
  of the log entry, the program and the published copy.

## Context
Multi-device sync with no silent data loss is a v1 requirement ([0002](0002-v1-scope.md)). Today's sync loses data by
design (M2 survey, issues #40, #42 and #43):
- Each sync replaces whole documents.
- The client never pushes during sync (a TODO), and the server wins on pull.
- There's no offline queue, so edits made offline or after a failed request are lost on the next pull.
- `dateModified` comes from the client, and the date comparison is broken, so the server almost always answers
  "changed".

[ADR 0008](0008-evolve-in-place-typescript.md) named the sync layer as the most likely part to replace.

Options considered, with research from 2026-12-03:
- **A sync engine.** No engine fits $0 inside one scale-to-zero container:
  - Electric, Zero and self-hosted PowerSync each need a second always-on service.
  - PowerSync Cloud's free tier deactivates after 1–2 weeks idle, and its licence is the source-available FSL.
  - Dexie Cloud's free tier covers about 3 production users.
  - Replicache is in maintenance, and Triplit has stalled.
- **Fixing whole-document sync.** Two devices editing different days of the log would still overwrite each other.
- **Our own per-record sync.** Tested in spike A (#75), described below.

**Spike A** (throwaway worktree, MongoDB 7.0 replica set in memory, Mongoose 9, Zod 4; never pushed): 512 lines in
all, of which the client is 94, the server 124, the clock 35 and the schemas 42. All 12 tests passed in 3 runs of
about 8 s. Two devices, sharing one account:
1. Edits made offline on A reach B, and B's earlier entries survive on A.
2. Edits to different fields on the same day are both kept.
3. Two edits to the same field converge on the later one, in either sync order.
   - 3b: two devices editing different fields of *one program* keep only the later program. This is expected under
     whole-program last-write-wins, and the test asserts it.
4. Delete against edit: the later one wins, in both directions.
5. A push whose response is lost and which is then retried creates no duplicate and no new revision.
6. Clock skew:
   - A clock 10 minutes behind is handled by the hybrid logical clock.
   - A clock 1 hour ahead would win every conflict for that hour. The server's clamp stops it, and the test shows
     that without the clamp it wins.
7. Two devices pushing concurrently while a third pulls: the third device received all 40 records.
   - **Without transactions it lost records on every run (31, 34 and 29 of 40).** The cursor moved past revisions
     whose writes hadn't landed yet.

## Decision
- **Records.** Each synced record carries:
  - an id: a UUID, or for a log entry the natural key `date:fieldId`;
  - a hybrid-logical-clock stamp (HLC), a string that sorts in time order;
  - a `deleted` flag (a tombstone);
  - a server-assigned `rev`.
- **What counts as one record:**
  - one log entry per date and field;
  - one program (whole-program last-write-wins);
  - one settings record per user, with the fixed id `settings`, holding only the current program;
  - *(since M6, [0039](0039-archived-targets.md))* one record per archived target.

  The list of saved programs is derived from the program records that aren't deleted, never stored as a list. If it
  were one last-write-wins list, two devices that each created a program offline would each overwrite the other's
  list, and one program would vanish from view (found in the consistency review).
- **Client.**
  - A local write stamps the record and puts it in an outbox, in the same IndexedDB transaction
    ([0022](0022-state-dexie.md)).
  - Sync first pushes the outbox. It then removes only the entries whose stamp was pushed, so an edit made during the
    push stays queued.
  - It then pulls everything after the client's cursor, merges each incoming stamp into its clock, and applies each
    record unless a newer local change is waiting in the outbox.
- **Server.** One endpoint, `POST /api/sync`: `{ changes, cursor }` in; `{ accepted, ignored, changes, cursor }` out.
  - A push runs in a MongoDB transaction. It first increments the user's revision counter, which serializes
    concurrent pushes for that user.
  - It validates each change with the shared Zod schema.
  - It clamps each stamp's wall time to at most 60 s past server time.
  - It writes a change only if its stamp is strictly newer, so a duplicate or stale change is ignored.
  - A pull reads the counter and the records with snapshot read concern.
  - A new user's first push retries on a duplicate-key error from the counter upsert (seen in the spike).
    *Superseded (#223): each push first locks the account ([0024](0024-auth-better-auth.md)), so pushes no longer race.*
- **Last write wins per record, by stamp.** Programs are merged as whole programs in v1. Merging field by field waits
  for evidence that users need it.
- **When sync runs:**
  - on app start;
  - when the device comes back online;
  - a moment after each local write (debounced);
  - on an interval;
  - in a hidden page only with unsent changes, and at once on the return to it (amendment of 2026-12-25).
- Sync is a module outside React behind one interface: the sync service boundary PRODUCT.md asks for, where gating
  or metering can go later.
- **Local mode** uses the same store and outbox, and never syncs.
  - **Sign-up:** every local record is pushed as the account's starting state.
  - **Signing in to an existing account:** local data is merged in the same way. Every local record is pushed, and
    last-write-wins per record settles any overlap (user decision, 2026-12-03).
  - Either way, local data is kept, as PRODUCT.md assumes.
  - The starter program has the fixed id `standard` ([0021](0021-database-mongodb.md)), so two devices merge their
    copies of it instead of duplicating it.
- **Tombstones** are kept indefinitely in v1. Revisit if storage grows.

## Consequences
- Sync needs MongoDB transactions, so a replica set. Atlas is one; the API tests use `MongoMemoryReplSet`.
- The old sync endpoints (`/api/log/sync`, `/api/programs/sync`, `/api/programs-list/sync`) and their write
  endpoints are replaced by `/api/sync`. Their M2 tests are retired with them, and the sync scenarios above become the
  new tests: unit tests for the clock and the merge, and API tests for push and pull.
- **Superseded by this design:** #40, #42 and #43 in the client, and #34 (the unescaped regex built in the old
  programs sync). Each closes when M4 removes the code it lives in.
- M6's "sync correctness with conflict tests" starts from these scenarios, plus end-to-end tests across two browser
  contexts.
- Logout with a non-empty outbox warns the user before it clears local data.

## Addendum: the wire format (2026-12-04, approved on #93)
Drafted in M4 step 7, for steps 9 and 10. Code: `shared/src/sync.ts`.

*Superseded in part by [0032](0032-entry-model.md): the record names (types, ids, fields) and the record data. The
HLC, the clamp, the change envelope, the cursor, paging, batching and `userId` stand.*

- **HLC string:** `<wall>:<counter>:<node>`, fixed width, so string order is time order.
  - `wall` is Unix ms, 15 zero-padded digits.
  - `counter` has 5 digits.
  - `node` is 16 lowercase hex digits, a random id per device kept in IndexedDB, which breaks ties.
  - Example: `001796358870123:00002:9f3c1a7be2d04c55`.
  - The server clamps `wall` to its clock plus 60 s (`HLC_MAX_DRIFT_MS`), stores the clamped stamp, and still names
    the stamp the client sent in `accepted`.
- **Change shape:** `{ type, id, hlc, deleted, data }`. `type` is `program`, `logEntry` or `settings`.
  *(Now `protocol`, `entry`, `settings` and `archivedTarget`: [0032](0032-entry-model.md),
  [0039](0039-archived-targets.md).)*
  - A tombstone (`deleted: true`) carries no `data`.
  - Pulled changes also carry `rev`.
  - Ids:
    - programs: a UUID, or `standard`;
    - log entries: `<YYYY-MM-DD>:<fieldId>`, and the server checks that the id matches `data`;
    - settings: always `settings`.
  - **Record data,** following [0021](0021-database-mongodb.md):
    - A program has a name, a description and up to 30 fields. Each field has an id, a name, a description, an
      icon key (not a URL), up to 6 levels (`intensity`, `rest`) and up to 4 params (`number` or `checkbox`).
      *Superseded by [0032](0032-entry-model.md): new names, sources, hidden targets and required defaults.*
    - A log entry is `{ date, fieldId, intensity, rest, params, notes }`, with `params` keyed by param id.
      0021's "level" is `intensity` and `rest`.
      *Superseded by [0032](0032-entry-model.md): an entry holds lines and a planned or done level, and the record
      names changed.*
    - Settings is `{ currentProgramId }`.
  - Every record object rejects unknown keys.
- **Cursor:** the user's revision counter, an integer. 0 means from the start. The client stores it and never does
  arithmetic on it.
  - Added in M4 step 9 (review of #127): a cursor beyond the user's counter (another account's, or from before a
    restore) starts again from 0, so the answer's cursor can be lower than the one sent. The client accepts it.
- **Request and response:**
  - In: `{ cursor, changes }`.
  - Out: `{ accepted, ignored, changes, cursor, more }`.
  - `accepted` and `ignored` are `{ type, id, hlc }` with the stamp that was sent. The client clears both from its
    outbox.
  - The pulled `changes` include the client's own just-pushed ones. Applying them is a no-op, and filtering them out
    isn't worth the complexity.
- **Pull paging:** changes after the cursor, in revision order, at most 500 or about 1 MB per page (always at least
  one change). When `more` is true, the client asks again with `changes: []` and the new cursor.
- **Push batching:**
  - The client sends at most 100 changes per request, and stops adding changes before 90 kB serialized. A change
    larger than that goes alone.
  - `/api/sync` alone gets a 256 kB JSON limit: the record caps allow a program of about 72 kB in ASCII, and about
    215 kB in a 3-byte script.
  - Each request is its own transaction (see Decision), so a failed batch leaves the earlier batches in place and
    can be retried as is.
- **`userId`:** never in a request; the server takes it from the session. In code it's a string, Better Auth's id
  (24 hex digits, `UserId` in `contract.ts`). The proposal for storage is a MongoDB ObjectId in our collections, to
  match Better Auth's own collections, so one query finds a user's documents everywhere (the #39 scan). Step 8
  confirms what Better Auth's adapter stores.

## Amendment (2026-12-24): fast clocks and stale cursors
From M6's sync steps (#30). The wire format is unchanged.
- **A device's own change can come back with an earlier stamp** ([#135](https://github.com/Sebsterio/protocool/issues/135)).
  The server cuts the stamp of a clock that is more than 60 s fast. So applying the own change that comes back isn't
  always a no-op, as the addendum says. Once the server has answered for a change, the version of that record that it
  sends next replaces the local one, whatever the stamps say. Otherwise the device would ignore newer edits from other
  devices, and overwrite them. Without such an answer, last write wins by stamp, so a server restored from a backup
  doesn't replace newer local data.
- **A record that keeps its own version can get a new revision.** When the server ignores a change whose stamp is later
  than the stored one, it gives the stored record a new revision, so that the device gets it even if it had skipped it
  before. A retried push from a right clock still makes no new revision.
- **The cursor is compared with the counter as it was before the push**
  ([#225](https://github.com/Sebsterio/protocool/issues/225)). A push raises the counter, which could hide a cursor from
  before a restore.

Note, 2026-12-24: while the Entry modal is open, sync doesn't send its entry (M-29 in
[tracker.md](../spec/tracker.md)); everything else, and all receiving, goes on. The change stays in the outbox, so it is
sent after the hold, or at the next start.

## Amendment (2026-12-25): a hidden page
From [#303](https://github.com/Sebsterio/protocool/issues/303) (user). A tab that nobody looks at
went on checking every minute: about 43,000 requests a month (calculated, not measured).
- **While the page is hidden,** the interval and the `online` event start a sync only when there are unsent changes. So
  these are still tried again every minute. (The rule for `online` is Claude's provisional choice.)
- **When it is hidden,** unsent changes are sent at once, and so is what is saved after that, because the browser may stop
  the page before the debounce ends.
- **When it is visible again,** a sync runs at once.
- A visible page keeps its check every minute, however long it goes without input.

## Amendment (2026-12-25): a restored server
From [#338](https://github.com/Sebsterio/protocool/issues/338). A cursor beyond the counter shows a restore only until
other pushes have raised the counter past it. And what a device had sent after the backup is lost on the server, while the
device no longer has it in its outbox.
- **The answer has a new field, `epoch`:** a random id for the server's data, the same for every account. It is one
  document (`syncEpochs`), which the server makes when there is none. Whoever restores a backup deletes it
  (`scripts/restore-test.sh`, step 5).
- **A device that gets another epoch than it knows** applies nothing of that answer. It queues all its records again, as at
  a sign-in, and starts again from cursor 0. Last write wins, so the newest version of each record ends up on the server.
- **The server forgets the clamped stamps** (#223) of all records before it makes a new epoch: the restored ones are older
  than what the devices send, and a newer version would be taken for a retry. This also happens once when this version is
  first released. Each time, a fast clock's change that was sent before, but whose answer the device never got, can win
  over a newer edit when that device syncs again.
- **What doesn't come back:** accounts made since the backup, what isn't synced (published copies, passwords), and the changes
  of a device that has never synced with this version.
- **An account made since the backup** is gone, but its devices still hold its data
  ([#439](https://github.com/Sebsterio/protocool/issues/439)). Logging in fails there, and signing up again, also with the
  same address, asks to delete that data (A-27). Cancel keeps it on the device, and Continue as guest makes it usable
  there. v1 can't move it into a new account: the device still counts as the old one's, so the next sign-up asks again.
  The same goes for an account that was deleted from another device. (*Accepted for v1 provisionally by Claude, as #31
  suggests.*)
- **The catch** (user, 2026-12-25): a restore can't undo a change that a device still has, a deletion included.
- **The request is unchanged,** and a client takes an answer without an epoch, so older and newer versions work together. A
  device that knows no epoch yet takes the first one it gets, and sends nothing again.
- Rejected: raising every counter in the restore script. It brings the missed changes, but not those the server lost.

## Amendment (2026-12-26): a clock that was ahead once
From [#438](https://github.com/Sebsterio/protocool/issues/438). A device's stamps never went back. After one edit with a
clock that was far ahead, all its later edits had stamps in the future too, so they could win over later ones from another
device (M-26), long after the clock was right again. *(Claude's provisional choice; the alternative was to accept it.)*
- **The device sets its clock back** at the end of a sync, when its last stamp is more than 60 s ahead of its time, nothing is unsent
  and there is no further page. It goes back to the newest stamp of its records, which the server has cut by then. If that has the
  same time as the clock, as on a device whose time is behind, nothing changes.
- **It gets a new node id** with that. The server takes a lower stamp from the same node for a retry and ignores it.
- **The data's generation is stored apart** (`meta.generation`) once the node id changes. Until then the first node id names it. A tab
  with an older version takes the new node id for cleared data, and starts its UI over; nothing stored is lost.
- **What stays:** edits made between the wrong time and the next complete sync still count as made when they are sent. A change that
  the server refuses keeps the clock ahead, because it stays unsent. So does a deletion that a full account ignored, of a record
  that the server never had: it keeps its stamp. Text that a tab with an older version keeps while it closes (#437) after the
  node id has changed is dropped at the next start.

## Amendment (2026-12-25): a guest logs in to an account with data
Decided by the user on [#423](https://github.com/Sebsterio/protocool/issues/423): keep both versions of a protocol that both have. Before, the guest's starter protocol could
replace the account's. The rules are Claude's provisional choices. Code: `client/src/data/guest-data.ts`.
- **The first sync reads everything the account has before it stores or sends anything.** One transaction then joins the
  two. If a page fails, the download starts over at the next sync. It waits while an entry is being edited (M-29).
- **A protocol that both have** stays as the account has it. The guest's gets new ids and becomes a protocol of its own if
  the guest changed it, or if entries of theirs wouldn't show otherwise. When nobody has edited the account's starter, the
  guest's replaces it, unless entries of the account wouldn't show in it.
- **The current protocol:** when both chose one, the account's choice wins if the guest's was a protocol that the account
  deleted, or one that both have and that stays as the account has it. Otherwise the latest choice wins.
- **Entries and archived targets** join the account's target when the target, its metrics and the levels they use mean the
  same there. Otherwise they go with the guest's copy.
- **A deletion on one side** doesn't delete anything of the other's.
- **Two entries on the same day and target,** one of each side, still follow "the latest change wins".
