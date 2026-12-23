# 0039. Archived targets keep their definition in a record of their own

- Date: 2026-12-24
- Status: Accepted
- Builds on: [0020](0020-sync-per-record.md), [0032](0032-entry-model.md), [0033](0033-targets-per-protocol.md)

## Context
"Archive" (P-21) and "Delete protocol, keep data" (P-6) keep a target's entries for the statistics, but nothing stores the
target's name, icon or metrics any more, or which protocol it was in. The statistics need all of them (S-7, S-9;
[#168](https://github.com/Sebsterio/protocool/issues/168)).

Options considered:
- a flag on the target, which stays inside its protocol: archived targets would count towards the limit of 30 (P-19) and
  the size of the record, and a deleted protocol would have to stay stored;
- the target's name and metrics copied into each entry: repeated in every entry, and a rename would miss old ones;
- a record of its own.

## Decision
- **A fourth synced record type, `archivedTarget`,** with the target's id as its id. Its data is the target as it was, plus
  the id and the name of its protocol. It syncs like the others: last write wins, with a tombstone.
- **Written** in the same transaction as Archive or "Delete protocol, keep data", one record for each target, hidden ones
  included. "Delete" with its data writes none.
- **A target counts as archived** when it has such a record, has entries, and is in no saved protocol. So a target that
  comes back (P-13, P-8) needs no clean-up, and neither does a target whose entries another device deleted.
- **The local database** gets a new version that adds the table and keeps all data.

## Consequences
- Targets archived before this is built stay unlabelled, and the statistics leave them out. The user expects no active users
  before v1.
- The records count towards an account's storage ([0038](0038-account-limits.md)), and account deletion removes them.
- An app from before this change can't read the new type. It has to be reloaded to sync again.
