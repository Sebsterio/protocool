# 0032. The entry model: lines, a planned or done level, and the protocol additions

- Date: 2026-12-05
- Status: Accepted. Superseded in part by [0033](0033-targets-per-protocol.md): the rules that existed because
  another protocol could hold the same target. Also by [0042](0042-last-tick-makes-the-level-done.md): details and level are
  no longer independent. The stored shapes stay.
- Supersedes in part: [0020](0020-sync-per-record.md) (the wire format's record names, and the shapes of the log
  entry, the program and the published copy), [0021](0021-database-mongodb.md) (the collection names, and the
  `programs`, `logEntries` and `publicPrograms` rows) and [0022](0022-state-dexie.md) (step 10's "one value per
  param", and the table names)
- Spec: [general.md](../spec/general.md), [tracker.md](../spec/tracker.md), [protocols.md](../spec/protocols.md)

## Context
M4 stored an entry as one flat record, `{ date, fieldId, intensity, rest, params, notes }`. It held one value per
param, Done was a program param, and intensity 0 stood in for "no level". The spec (PR #156) wants an entry made of
lines, each a log or a plan, and a level that is planned, done or absent. The disparity report on #165 traces the
flattening to ADR 0021's data model, ADR 0020's wire-format addendum and ADR 0022's step-10 addendum. None of them
asked whether rows were intended.

There is no production data before M5 ([0013](0013-start-fresh-data.md)), so the format can change now without a
migration. The protocol fields that M6 will show (sources and the republish permission) are stored now for the same
reason: after M5, each format change needs a migration.

## Decision

### Names
#159 applies the renames in [general.md](../spec/general.md#concepts) to the wire format and the stored names:

| Today | After #159 |
|---|---|
| change types `program`, `logEntry` | `protocol`, `entry` |
| `ProgramData`, `PublicProgram`, `ProgramId`, `LogEntryData`, `LogEntryId`, `FieldId` | `ProtocolData`, `PublicProtocol`, `ProtocolId`, `EntryData`, `EntryId`, `TargetId` |
| a program's `fields`; an entry's `fieldId` | `targets`; `targetId` |
| a field's `params` | `metrics` |
| `rest`, on a level and on today's entry | `recovery` |
| the settings' `currentProgramId` | `currentProtocolId` |
| collections `programs`, `logEntries`, `publicPrograms` | `protocols`, `entries`, `publicProtocols` |
| Dexie tables `programs`, `logEntries`; `meta.mode` `"local"` | `protocols`, `entries`; `"guest"` |

Unchanged: `settings`, `syncCounters`, `outbox`, `meta`, `levels`, `intensity`, and the starter's fixed ids (`standard`
and `standard-<name>`). The entry's `params` isn't renamed: #161 replaces it with `details` and `level`.

### The entry
`EntryData`, in `shared/src/sync.ts`:

```ts
EntryData = {
  date: LocalDate;           // YYYY-MM-DD, the user's local calendar date
  targetId: TargetId;
  details: Line[];           // at most 20, in display order (M-4)
  level: EntryLevel | null;  // null is "no level" (M-14)
  notes?: string;            // 1 to 1000 characters (M-3), not only whitespace (M-22)
};
Line = {
  values: Record<MetricId, number | boolean>; // at most 3 keys; numbers are whole, 0 to 99,999 (M-4, P-27)
  done: boolean;             // true: a log; false: a plan (M-4)
};
EntryLevel = {
  levelId?: LevelId;         // the target's level it was set from; absent for a custom level (M-15, M-21)
  intensity: number;         // whole, 0 to 10, copied when the level is set (M-15, M-21)
  recovery: number;          // whole, 0 to 14 days, copied when the level is set (M-15, M-21)
  done: boolean;             // false: planned; true: done (M-11)
};
```

- **One entry per target and day,** with the id `<date>:<targetId>`, as before. The server checks that the id matches
  `data`.
- **Lines have no ids** (user, 2026-12-05). They're edited only inside their entry, and sync merges whole entries, so
  an id would identify nothing. The modal keys its rows with ids kept only in React state. A new line goes at the end
  (M-6).
- **Values are keyed by metric id.** A line can lack a value for a metric: one added to the target after the line was
  written, or a number box the user emptied. The modal then shows an empty box (or an unticked checkbox), Save stores a
  value only for an input the user changed, and the cell shows `?` in its place, as in `3·?·20` (T-8; user,
  2026-12-05). An input counts as changed when its final state differs from how it opened, so ticking and unticking a
  checkbox stores nothing *(derived)*.
- **A line keeps the values of metrics removed later** (M-21), stored but not shown, until its entry is saved again.
  Save writes only the values of the current protocol's metrics, so a line holds at most 3 values, like a target's
  metrics (P-27; user, 2026-12-05). ~~A value that another protocol's copy of the target still uses goes too.~~
  *(Superseded by [0033](0033-targets-per-protocol.md): no other protocol holds the target.)* Untouched
  entries, their cells and their tails don't change. This closes #128, which proposed a cap of 4, the metric cap then.
- **The level is a snapshot** (M-21). Tapping a level (M-12) writes the level's id and its current intensity and
  recovery; saving Custom (M-15) writes the two numbers and no id. Other writes keep the snapshot as stored: Duplicate
  copies it, and D-4 changes only its `done`. So editing or deleting a level in the protocol changes no entry, and the
  tracker draws cells and tails from the snapshot alone (T-6, T-7, T-9), never from the protocol.
  - The level's state is set only when the level is: a Save that leaves the level untouched keeps its state, so a
    planned level, custom or not, stays planned after its day (M-12; *derived*).
  - The modal marks the selected level by `levelId` (M-21), so two levels with equal intensities can't both look
    selected.
  - When the target has no level with that id (deleted later, or copied from another target, D-2), the modal shows
    the level as Custom, prefilled with its snapshot. Saving without changes keeps it as stored, `levelId` included (user, 2026-12-05). *(The original reason,
    that the same target in another protocol might still have that level, went with
    [0033](0033-targets-per-protocol.md).)*
- **No level is `null`,** never intensity 0: intensity 0 is a valid level (P-28).
- *(Superseded by [0042](0042-last-tick-makes-the-level-done.md).)* **Details and level are independent** ([general.md](../spec/general.md#lines-and-level)). The lines' `done`
  and `level.done` are separate fields, and no write derives one from the other: ticking a line leaves the level alone,
  and setting, changing or clearing the level leaves the lines alone (also Q-5).
- **An empty entry is never stored** (M-22): no lines, `level: null` and no notes. The data layer turns a write of an
  empty entry into a tombstone when a live record exists, and into no write otherwise. This covers Save (M-20), Clear
  level (M-14) and removing the last line. Notes of only whitespace count as none. Lines whose values are all of
  removed metrics still count, so such an entry reads "Edit entry" and can be deleted even when its cell shows no
  text (M-1, M-17, M-22; *derived*).
- **Delete and Undo** (M-17): Delete writes a tombstone, and Undo writes the entry again with a new stamp, which wins
  like any later write. (Since 2026-12-12, #219: Undo writes nothing when something newer has replaced the tombstone,
  M-17.)
- **Entries outlive targets.** An entry needs no protocol that holds its target (an archived target, P-21), so nothing
  checks that its target exists.

### The protocol
```ts
ProtocolData = {
  name: string;              // 1 to 100 characters, trimmed (P-15)
  description: string;       // up to 2000
  targets: Target[];         // at most 30, hidden ones included (P-19); ids unique
  sources: Source[];         // at most 20 (P-14)
};
Target = {
  id: TargetId; name: string; description?: string; icon: string; // as today (P-25, P-26)
  hidden?: true;             // hidden (P-22); absent: shown
  levels: Level[];           // at most 6 (P-28); ids unique
  metrics: Metric[];         // at most 3 (P-27; 4 today); ids unique
};                           // at least one level or one metric (P-29)
Level = { id: LevelId; label: string; intensity: number; recovery: number }; // 1–30 chars; whole 0–10, 0–14 (P-28)
Metric = { id: MetricId; label: string } &   // label 1–30 characters (P-27)
  ({ type: "number"; default: number }       // whole, 0 to 999
   | { type: "large-number"; default: number } // whole, 0 to 99,999 (added on 2026-12-26, #487)
   | { type: "checkbox"; default: boolean });
Source = {
  id: Uuid;                  // the published copy it was imported from
  name: string;              // that copy's name, 1 to 100 characters
  author: string;            // its author's display name, 1 to 100 characters
  allowRepublish: boolean;   // the publisher's choice (P-32)
};
PublicProtocol = ProtocolData, with no `hidden` on its targets, plus { id, author, publishedAt, allowRepublish };
                             // author: 1 to 100 characters, like Source.author (today it has no cap)
```

`LevelId` and `MetricId` are today's `LocalId` (`[A-Za-z0-9_-]{1,36}`), local to their target. They can't be names
every object inherits (`constructor`, `__proto__`, `toString` and the rest of `Object.prototype`'s, as a fixed list):
a line's values are keyed by metric id *(added by the whole-branch review of M4a; confirmed by the user, 2026-12-12)*.

- **Metric defaults** are required and match the metric's type (P-27). No metric is reserved: Done belongs to the
  line.
- **A target needs a level or a metric** (P-29), in the schema. A blank target from Add target (P-17) exists only in
  the editor's state until Save.
- **Hidden targets** stay in `targets`, in place, with `hidden: true`. Show removes the flag and moves the target to the
  end (P-20). They count toward the 30 (P-19), and Duplicate keeps the flag (P-22).
- **Sources** (P-14). Saving a library copy (P-13) sets the new protocol's sources to the copy's own, plus the copy
  itself at the end. Duplicate (P-5) copies them, and nothing else writes them. Past 20, an import drops the oldest
  source after the first, so the original and the 19 newest stay (user, 2026-12-05).
- **The republish permission lives on each source,** not on the protocol. Publishing stores the publisher's choice as
  the copy's `allowRepublish`. Saving the copy copies it into the new source, and a duplicate inherits it with the
  sources. A protocol can be published only if none of its sources has `allowRepublish: false` (P-32). So imports and
  their duplicates inherit the permission with no field of their own, along any chain of imports. A flag on the
  protocol would repeat what the sources already say, and could disagree with them.
- **Publishing** (P-31, P-32): `POST /api/library` takes `{ protocol: ProtocolData, allowRepublish: boolean }`. The
  server publishes only the visible targets (without `hidden`), the sources as sent, and the account's name as the
  author. The request schema refuses (400) a protocol with a source that disallows republishing. Until M6 adds the
  checkbox, the client sends `allowRepublish: true`, its default. *(Added 2026-12-24.)*

### What the schema enforces, and what only the UI does
The shared Zod schemas check every record on the server and in the client's writes, so the schema rules hold on every
device and on the server.

| Rule | Enforced by | Why |
|---|---|---|
| Shapes, strict objects, ranges and caps: M-3, M-4, M-15, P-14's cap, P-15, P-19, P-25, P-27, P-28 | schema | a property of the record alone |
| A live entry isn't empty (M-22) | schema; the data layer writes a tombstone or nothing | the same |
| No level is `null` (M-14) | schema | the same |
| A target has a level or a metric (P-29) | schema | the same |
| Strings are well formed (no lone surrogates) and hold no control characters (U+0000 to U+001F), except line feed and tab in descriptions and notes *(derived)* | schema; for account names, Better Auth's sign-up hook (#161) | JSON escapes each as 6 bytes, so a valid protocol could pass the 256 kB body limit (below). An author's name becomes a source's, so it follows the same rule |
| Target ids are unique in a protocol, level and metric ids in a target *(derived)* | schema | entries and lines refer to them by id (M-21) |
| Level and metric ids aren't names every object inherits *(user, 2026-12-12)* | schema | a line's values are keyed by metric id |
| An entry's id matches its date and target | server; the data layer refuses a mismatch | as today |
| Hidden targets aren't published (P-31) | server, at publish | |
| No publishing when a source disallows it (P-32) | the publish request's schema; the UI disables Publish (M6) | |
| The day rules: Add log and Add plan by day (M-6), no Done in the future (M-8), the level's state by day (M-12, M-15), the switch on today only (M-13), a copy to the future plans everything (D-4) | UI only | "today" is the device's local date (below) |
| Values and `levelId` match the target's metrics and levels, and each value's type matches its metric | UI only | an entry names no protocol; a target can sit in several protocols with different metrics and levels; removed metrics' values stay until the next save (M-21) |
| Labels and names are unique (P-25, P-27, P-28) | the editor | entries refer to ids, so a repeated label breaks nothing stored |
| Sources can't be edited (P-14) | the UI | |

The day rules can't be server rules. "Today" is the user's local calendar date on the device that writes. The server
knows neither the user's time zone nor which device's clock is right, and an entry that was valid where it was written
(a log made while travelling, or on a device whose date runs ahead) must still sync. So the records accept any
combination of date and `done`, and the UI keeps the rules.

P-32 is a courtesy the app keeps, not a security boundary: a modified client can drop the sources before publishing.

### Sync invariants (ADR 0020, unchanged)
- An entry, a protocol and the settings are each one record, and the last write wins per whole record, by HLC stamp.
  Two devices that edit one cell offline keep only the later entry, its lines included, as with today's flat record.
  Merging line by line would need line ids, which this ADR decides against.
- A delete is a tombstone with no data, and a later write revives the record (Undo, M-17).
- Every record object is strict: the server and the client's write checks refuse unknown keys.
- The clamp, the cursor, paging and batching don't change. Sizes, measured in the review of this ADR:
  - The largest valid protocol (30 targets with 6 levels and 3 metrics, all hidden, and 20 sources) is about 76 kB in
    ASCII and about 167 kB in a 3-byte script, under the 256 kB body limit. ADR 0020's 215 kB was 72 kB × 3, an
    overestimate.
  - With control characters or lone surrogates it would reach about 312 kB (today's schema: about 285 kB), get a 413
    and stay in the outbox. So the schemas refuse them (above).
  - The largest entry is about 7 kB: 20 lines of 3 values, and 1000 characters of notes in a 3-byte script.
  - #161's body-limit tests build these worst cases. The old tests built a 200 kB entry from thousands of params,
    which the caps now refuse, as #128 says.

### Storage: no migration
There's no production data before M5, so nothing is migrated. The format changes twice in M4a: the names in #159,
then the shapes in #161.
- **Dexie.** Each of those PRs bumps the database version once: to 2 in #159, to 3 in #161. Each upgrade empties
  every table, `meta` included, except `meta`'s `node` and `clock`, so this device's stamps keep increasing. Version 2
  also deletes the old tables (`programs: null`, `logEntries: null`). #161 keeps version 2's declaration, so a
  version-1 device that skips it still loses them. The device then starts as a fresh install (P-8).
- **Server.** The record models keep their envelope: `data` is Mixed and validated by the shared schemas
  ([0021](0021-database-mongodb.md) addendum). #159 renames the collections and the library model's `fields`, and
  #161 adds `sources` and `allowRepublish` to the library model.
- **Dev database.** It's replaced, not migrated, and not during the run: the run's tests, end-to-end ones included,
  use in-memory databases. After the run, the user connects a fresh dev database with a new account (user,
  2026-12-05). Until then, the old one doesn't match the format: an account's records from before #159, or from
  between #159 and #161, can't sync after the change (`settings` keeps its name, but not its shape), and a copy
  published between #159 and #161 can't be read after #161. To try the app at a stop, use guest mode or an account
  created after the change, and don't publish.

### Which PR builds what
- #159: the names above, Dexie version 2, the collection names, and the starter's name "Standard protocol" (P-8),
  with no other change in behaviour.
- #161: the shapes and the schema rules above, the server (publishing, hidden targets, P-32), sync, Dexie version 3,
  and the data layer's rules (empty entries, the level snapshot, sources on import and on duplicate). The starter
  loses its `done` metric (P-8, P-27): the schema can't catch it, because "done" is no longer reserved. The display
  name (`DisplayName` in `server/auth.ts`) gets the string rule above, at sign-up and on any name change.
- #162: the Entry modal, the cell text and Duplicate, with the UI rules above (the day rules, missing values, a level
  the target no longer has). Notes drop pasted control characters other than line feed and tab, so a write can't fail
  on them.
- #163: the protocol editor: Add target, hidden targets, the delete dialogs, and at most 3 metrics per target. Its
  text inputs drop pasted control characters in the same way.
- M6: showing the sources, the republish checkbox, and Publish disabled with its reason.

## Consequences
- ADRs 0020, 0021 and 0022 say in their status what is superseded, with notes at the main places. The rest of them
  stands: per-record last write wins, tombstones, the outbox, the clamp, the cursor, paging and batching.
- Nothing stores an archived target's definition (its name, icon, metrics and levels) once no saved protocol holds
  it, nor the labels of removed metrics. So statistics can't label those entries until M6 decides how (user,
  2026-12-05; #168). Targets archived before then may stay unlabelled. *(Decided in
  [0039](0039-archived-targets.md): an archived target keeps its definition in a record of its own.)*
- Statistics (S-*) read details and levels as separate sets.
- From M5 on, any change to these shapes needs a migration.
- #164 corrects PRODUCT.md's description of the old log entry.
- A snapshot keeps its `levelId` even when the current protocol no longer has that level, so switching to a protocol
  that still has it shows it selected again. *(Superseded by [0033](0033-targets-per-protocol.md): no other protocol
  holds the target, so the `levelId` is kept only to record what was logged.)*

Note, 2026-12-24: the Entry modal saves by itself, one part of the entry at a time (M-30). So a line keeps the values of
removed metrics until the entry's lines are edited, not until any save of the entry, and Clear in the quick bar is the
only Delete (M-17). Where this ADR says Save (M-20), it means these saves.
