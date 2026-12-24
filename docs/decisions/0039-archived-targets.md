# 0039. Archived targets keep their definition in a record of their own

- Date: 2026-12-24
- Status: Accepted
- Builds on: [0020](0020-sync-per-record.md), [0032](0032-entry-model.md), [0033](0033-targets-per-protocol.md)

## Context
"Archive" (P-21) and "Delete protocol, keep data" (P-6) keep a target's entries for the statistics, but nothing stores
the target's name, icon or metrics any more, or which protocol it was in. The statistics need all of them (S-7, S-9;
[#168](https://github.com/Sebsterio/protocool/issues/168)).

Options considered:
- a flag on the target, which stays inside its protocol: archived targets would count towards the limit of 30 (P-19)
  and the size of the record, and a deleted protocol would have to stay stored;
- the target's name and metrics copied into each entry: repeated in every entry, and a rename would miss old ones;
- a record of its own.

## Decision
- **A fourth synced record type, `archivedTarget`,** with the target's id as its id; the server and the data layer refuse
  a mismatch, as for entries. Its data is the target as it was, plus the id and the name of its protocol. It syncs like
  the others: last write wins, with a tombstone.
- **Written** in the same transaction as Archive or "Delete protocol, keep data", one record for each target, hidden
  ones included. "Delete" with its data always writes a tombstone for each of its targets, also when
  this device knows no such record: another device may have archived the target, and the later choice wins.
- **A target counts as archived** when it has a live record and is in no saved protocol. The statistics list it only while
  it has entries. So a target that comes back (P-13, P-8) needs no clean-up, and neither does a target whose entries
  another device deleted.
- **An entry whose target has no record and is in no saved protocol is left out** of the statistics (S-8): one that this
  device had never seen when its target was deleted (P-35), or one whose target was lost when another device's edit of
  the protocol won.
- **The local database** gets a new version that adds the table and keeps all data.
- **Lists of record types that the compiler doesn't check** need the new type too: `TYPES` in `server/sync/sync.ts` (the
  pull), `deleteAccount` in `server/owner.ts`, `enqueueAll` in `client/src/data/local-data.ts` (a guest who signs up), and
  `allTables` in `client/src/data/db.ts` (write transactions, and clearing the device). Each gets a test.

## Consequences
- Targets archived before this is built stay out of the statistics. The user expects no active users before v1.
- The records count towards an account's storage ([0038](0038-account-limits.md)), and account deletion removes them.
- An app from before this change can't read the new type, so its sync fails until it runs the new version. So this is
  built before the service worker, which could keep an old version open for long (A-17).
- *(Added 2026-12-24.)* A tab that still runs such an app and empties the device (log out, for example) leaves the
  archived targets on it, for the next account to take over. Accepted for this version, because no users are expected
  before v1. [ADR 0022](0022-state-dexie.md)'s last addendum says what the next new table needs.
