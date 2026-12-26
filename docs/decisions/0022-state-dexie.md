# 0022. Client state: Dexie (IndexedDB) as the store, TanStack Query for server data

- Date: 2026-12-03
- Status: Accepted, amended 2026-12-24 (see the last addendum) and 2026-12-26 (see [0020](0020-sync-per-record.md)). Superseded in part by [0032](0032-entry-model.md): step
  10's "one value per param", and the table names.

## Context
Today the client keeps everything in Redux 4 with thunks, persisted to localStorage by redux-persist:
- The prototype's Redux structure was reorganised about five times (PRODUCT.md).
- Known bugs come from keeping the in-memory copy and the persisted copy in step. For example, the `LOG_SYNCED`
  reducer drops the rest of the log state (#43).
- Two open tabs each persist the whole store, and the last one to write overwrites the other's copy.
- redux-persist's last release, 6.0.0, was in 2019.
- The sync design ([0020](0020-sync-per-record.md)) needs each record and its outbox entry written atomically.
  Persisting an in-memory store after the fact can't give that.

[ADR 0008](0008-evolve-in-place-typescript.md) kept "a global store" unless evidence showed a whole class of bugs
would go away.

Options compared on 2026-12-03:
- **Dexie as the store.**
  - Dexie 4.4 wraps IndexedDB, and `dexie-react-hooks` 4.4 provides `useLiveQuery`.
  - Since Dexie 3.2, live queries also see writes from other tabs and workers, through a BroadcastChannel
    ([docs](https://dexie.org/docs/Dexie/Dexie.on.storagemutated)).
  - TanStack Query 5.108 handles data that lives only on the server.
- **Redux Toolkit with IndexedDB persistence.**
  - RTK 2.16 slices with entity adapters, a listener that writes to IndexedDB, and RTK Query.
  - It keeps two copies in step by hand, and redux-persist has no maintained successor.

## Decision
- **IndexedDB, through Dexie 4, is the single source of truth** on the device. It holds the domain data (programs,
  log entries, settings), the sync outbox and the sync cursor.
  - Local mode uses the same database and never syncs.
- **A small data layer** in `client/src/data/` is the only code that touches Dexie:
  - read hooks per entity, built on `useLiveQuery` (for example, log entries for a date range);
  - write functions that stamp the record and write it and its outbox entry in one Dexie transaction.

  Components use only this layer.
- **The sync service** ([0020](0020-sync-per-record.md)) is a module outside React that reads the outbox and applies
  pulled records through the same layer.
- **Server-only data** goes through TanStack Query 5, which covers the public library. The auth session comes from
  Better Auth's client ([0024](0024-auth-better-auth.md)).
- **UI state stays in React state and context**: modals, alerts, the program being edited before it's saved.
  There's no global UI store.
- **Removed:** `redux`, `react-redux`, `redux-thunk`, `redux-persist`, `redux-logger`, `reselect` and `re-reselect`.
  ADR 0008's global-store shape is replaced; the evidence is above.
- **Persistent storage:** the app asks the browser for it with `navigator.storage.persist()` after the first write.

## Consequences
- **Migration order.** The React 19 step ([0018](0018-react-19.md)) moves to react-redux 9 as a stopgap, and this
  migration then removes Redux.
- **No migration of old localStorage data.** No deployment has existed since Heroku
  ([0013](0013-start-fresh-data.md)).
- **Tests.**
  - The data layer and the sync service are unit-tested against an in-memory IndexedDB.
  - Component tests combine it with MSW ([0019](0019-test-stack.md)).
  - `fake-indexeddb` is the new devDependency for this, named in its M4 issue.
- **Data loss on iOS.** Safari deletes the storage of a site that isn't installed after 7 days without use. Signed-in
  users have the server copy. For local-mode users, M6 decides on a nudge to install the app, or an export. *(Decided:
  the Account page suggests an account, [A-18](../spec/general.md).)*
- **Logout** clears the Dexie database, after warning the user if the outbox isn't empty.

## Addendum: M4 step 10 (2026-12-04)
Built in M4 step 10 (#96). Code: `client/src/data/`, `client/src/sync/sync-service.ts`, `client/src/contexts/`.
- **The record model is the wire model** of ADR 0020's addendum, so the UI changed with it:
  - fields have ids, and log entries refer to them, so renaming a field keeps its history;
  - a log entry holds one value per param, instead of rows of "sets" *(superseded by [0032](0032-entry-model.md):
    an entry holds lines, each a log or a plan)*;
  - a field stores an icon key, mapped to an image in `client/src/assets/icons/field-icons.ts`;
  - log entries are keyed by the local calendar date (`YYYY-MM-DD`);
  - the rest look-back is derived from the log, instead of being stored on the program (`maxCustomRest`).
- **One clock per device, across tabs.** A stamp is made inside the Dexie read-write transaction that writes the
  record and its outbox entry, from the clock stored in `meta`. IndexedDB serializes overlapping read-write
  transactions, also across tabs, so one node's stamps only increase, which step 9's server relies on.
- **Tables:** `programs`, `logEntries`, `settings` (tombstones are kept), `outbox` (one entry per record), `meta`
  (`node`, `clock`, `cursor`, `mode`, `accountId`, `persistAsked`). *(Superseded by [0032](0032-entry-model.md):
  `protocols` and `entries`, and `mode: "guest"`. [0039](0039-archived-targets.md) adds `archivedTargets`.)*
- **A library program**, once saved, keeps the library copy's id and is the user's own: it's edited in place, no
  longer forked on its first edit.
- **Joining an account** (sign-up or sign-in) pushes every local record with the cursor at 0, and the server's
  last-write-wins merges them. Two refinements:
  - **The defaults carry a floor stamp.** The starter program and the default settings that the app writes itself
    are stamped `wall 0, counter 0` for this node, without advancing the clock. A fresh device then can't override
    an account's current program or its edited starter, and any real edit on any device wins over them.
  - A device last used by a **different account** clears its data first, after asking when that account's changes
    are still unsent. Data never moves from one account to another. *(Since 2026-12-24 it always asks,
    [A-27](../spec/general.md), #348.)*
- **Sync runs for one identity:** only when the device's `accountId` is the session's user. A pulled answer is applied
  only if that still holds inside its transaction. Clearing the device first pauses sync and waits for a running one.
- **A record the server refuses** (400) is set aside, counted as `rejected`, and doesn't block the rest. Writes are
  checked against the shared schemas first, so the UI normally can't produce one.
- **An expired session** (#124) keeps the local data and the outbox, says so, and offers sign-in. Signing in again
  as the same user sends what's waiting.
- **Logout** tries a sync first, asks before losing unsent changes, then clears the database.
- **Server-only data:** TanStack Query, for the public library.
- **UI state:** React contexts for alerts, the modal and the session.

## Addendum: local data is bound to its owner (2026-12-22, M5, [#222](https://github.com/Sebsterio/protocool/issues/222))
Tabs share one database, so a tab can still show, or be about to save, what another tab has cleared since. Code:
`client/src/data/device.ts`, `write.ts` and `empty-tables.ts`, `client/src/contexts/device.tsx`.
- **`meta.node` names one generation of the local data.** It is random, and every clear removes it. Joining an account
  with a guest's data keeps it, so open drafts survive signing in. Nothing new is stored. *(Since 2026-12-26 the node id can
  change with the data still there; the generation is then in `meta.generation`. See [0020](0020-sync-per-record.md).)*
- **A tab writes only to the generation its UI shows.** `write()` compares the two inside the transaction, and refuses
  the write if they differ. Only the starter protocol that the app writes by itself is exempt.
- **The UI is keyed by the generation.** When any tab clears the data, the others start their UI over, with an alert: an
  open editor, the Undo toast and unsaved input go. That is the visible part. A tab in the background can lag, so the check
  in `write()` is the guarantee.
- **A clear names what it clears:** the generation, its owner, and the unsent changes the user agreed to lose. If the
  data was replaced, it clears nothing. If another change is waiting by then, the app asks again. The starter protocol
  is written back in the same transaction.
- **Joining an account is one transaction,** so two tabs that sign in at once can't mix two accounts' data.
- **A tab follows the device's owner.** When another tab changes the owner, this tab drops its user at once, so that nothing
  new is saved as theirs, and looks the session up until the server answers. If the session goes on although the device
  was cleared, the tab joins it, as a reload would.
- **Sync** checks the generation and the owner in the transactions that read the outbox and apply an answer, so a late
  answer can't reach data that was cleared and joined again.

## Addendum: later versions, and the start (2026-12-24, M6, [#30](https://github.com/Sebsterio/protocool/issues/30))
Code: `client/src/data/db.ts`, `client/src/contexts/auth.tsx`.
- **From database version 4 on, an upgrade keeps the data.** The service worker lets a tab stay on an old version of the
  app ([A-17](../spec/general.md)), and such a tab goes on using the upgraded database. So a new version has to leave the
  tables in a state that the version before it can use.
- **An old tab that empties the device leaves the tables it doesn't know.** The next account on that device would take
  their rows over. So the next version that adds a table needs a mark in `meta` that shows this; the note in `db.ts` says
  how. Version 4 doesn't have it, because no users are expected before v1.
- **The start waits at most 3 seconds for the session.** Then the app opens with the local data and, except in
  guest mode, asks again until the server answers (#225, #297).
- **Guest mode wins over a session that is still there,** at every start. Only a log in or a sign-up joins the data to an
  account. Leave guest mode ends such a session first (A-6, A-9).

## Addendum: a guest's start doesn't wait (2026-12-25, [#423](https://github.com/Sebsterio/protocool/issues/423))
The start waits for the session, at most 3 seconds, only when the device isn't in guest mode. Guest mode wins over a
session anyway, so a guest's start has nothing to wait for.
