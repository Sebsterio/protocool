# 0021. Database: stay on MongoDB (Atlas free tier, Mongoose 9), with a structured data model

- Date: 2026-12-03
- Status: Accepted. Superseded in part by [0032](0032-entry-model.md): the collection names, and the `programs`,
  `logEntries` and `publicPrograms` rows. Superseded in part by [0033](0033-targets-per-protocol.md): field (target)
  ids are no longer kept when a program is copied or downloaded, so programs don't share a history.

## Context
Today the database is MongoDB on Atlas, used through Mongoose 6:
- Program `fields` and log entry `content` are stored as JSON strings, which blocks validation and statistics.
- Nothing enforces one log or one programs list per user (#65), and program ids can collide across users (#35).
- Deleting a user leaves their data behind (#39).
- The log keys entries by field *name*, so renaming a field orphans its history.

[ADR 0008](0008-evolve-in-place-typescript.md) keeps the database unless the evidence shows a whole class of bugs
goes away. Options compared on 2026-12-03:
- **MongoDB: Atlas free tier and Mongoose 9.13.**
  - The free cluster has 0.5 GB and runs MongoDB 8.0.
  - It pauses after 30 days with no connections, with an email 7 days before, and is resumed by hand. It can't enable
    backups; the docs point to `mongodump`
    ([Atlas docs](https://www.mongodb.com/docs/atlas/pause-terminate-cluster/)).
  - Prisma 7 dropped MongoDB, so Mongoose is the ORM.
- **Postgres: Neon's free tier and Drizzle, with PGlite for tests and dev.** Claude recommended this.
  - Constraints would make the bug classes structural: cascading deletes for #39, unique keys for #65 and #35.
  - Neon's free tier never pauses, keeps 6 hours of restore history and has 10 branches for PR previews.
  - PGlite runs in-process, with no 600 MB binary download.
  - Neon runs only on AWS and Azure ([regions](https://neon.com/docs/introduction/regions)), so Cloud Run would sit
    in the same city as the database.
- **Postgres with Prisma 7.** Its PGlite support is partial: migrations aren't supported.

The user chose to stay on MongoDB. Unique indexes and code fix the same bugs, the churn is lower, and the bar of
ADR 0008 wasn't cleared. Spike A (see [0020](0020-sync-per-record.md)) showed that the new sync design works on
MongoDB with transactions.

## Decision
- **MongoDB stays:** the Atlas free tier in production, and Mongoose 9 (from 6) in TypeScript.
  - Schemas use `strict: "throw"`, so an unknown field is an error rather than silently dropped (the #41 class).
  - Zod schemas from `shared/` validate every request at the API boundary.
- **Data model.** Structured documents, with no JSON strings. Synced records carry `id`, `hlc`, `rev` and `deleted`
  ([0020](0020-sync-per-record.md)).

  | Collection | One document per | Unique index |
  |---|---|---|
  | user, session, account, verification, rateLimit (Better Auth's own names, [0024](0024-auth-better-auth.md)) | account, session and so on | email (on user) |
  | programs | program: name, description, and `fields` (each with an `id`, name, icon, `levels` and `params`) *(superseded by [0032](0032-entry-model.md))* | `{ userId, id }` |
  | logEntries | user, date and field: `{ date, fieldId, level, params }` *(superseded by [0032](0032-entry-model.md))* | `{ userId, id }` (`id` = `date:fieldId`) |
  | settings | user: the current program only (replaces programs-list); `id` is always `settings` | `userId` |
  | archivedTargets *(added by [0039](0039-archived-targets.md))* | archived target: its definition, and its protocol's id and name | `{ userId, id }` |
  | syncCounters | user: the latest `rev` | `userId` |
  | publicPrograms | published copy: author id, author name taken from the account, `fields`, `publishedAt` *(superseded by [0032](0032-entry-model.md))* | `id` |

  - Every synced collection also has an index on `{ userId, rev }`.
  - **Saved programs** are the user's program records that aren't deleted. They're never stored as a list
    ([0020](0020-sync-per-record.md)).
  - **Ids** are UUIDs created on the client, except where a fixed id is noted:
    - **Field ids** are created with the field, and kept when a program is copied, downloaded or published. Log
      entries refer to fields by id, so renaming a field keeps its history, and the same exercise keeps one history
      across programs, as today's keying by name does. *(Superseded by [0033](0033-targets-per-protocol.md): copies
      and downloads get new target ids, and each protocol keeps its own history.)*
    - **The starter program** has the fixed program id `standard` and fixed field ids.
    - **A published copy** gets a new `id`, so two users who publish their copy of the same program don't collide.
  - **Log entry dates** are the user's local calendar date, `YYYY-MM-DD`.
  - The user document leaves room for a plan or entitlements field (PRODUCT.md), but none is built.
- **Account deletion** (#39, built in M4):
  - Our collections are cleared of the user's documents in one transaction, inside Better Auth's `beforeDelete`
    hook.
  - Better Auth then deletes its own user, session and account documents, outside that transaction. If that second
    part fails, the account remains with no data, and deleting again finishes the job.
  - A test deletes a user, then scans **every collection in the database**, Better Auth's included, and fails if any
    document still refers to that user. This turns #39 into a check that can't silently miss a new collection.
- **Tests** use `MongoMemoryReplSet`, because sync and auth need transactions. The pinned server version moves from
  7.0 to 8.0, to match Atlas, once Mongoose 9 is in.
- **Development:** [ADR 0014](0014-local-dev-database.md) stands, with a free Atlas dev database. Tests and cloud
  sessions need no secrets.

## Consequences
- M5 adds two scheduled jobs:
  - a keep-alive that touches the database, so the free cluster never reaches 30 days without connections;
  - a `mongodump` backup to storage the project controls. Not GitHub artifacts, because the data includes users'
    emails.
- **Cloud Run region.** M5 picks a Google Cloud region where the Atlas free tier is offered, close to the Cloud Run
  region and to EU users ([0009](0009-hosting-cloud-run.md)).
- **PR previews** ([0010](0010-cicd-previews-no-staging.md)) each use their own database on a shared free cluster.
  That database is dropped when the PR closes.
- **Mongoose 9 API changes.** It removes `findByIdAndRemove`, `findOneAndRemove` and `Model.remove`. Spike A showed 7
  API tests failing on them, at `server/routes/api/auth.js:113`, `log.js:49`, `programs-list.js:75` and
  `programs.js:85` and `:99`. Their replacements are `findByIdAndDelete`, `findOneAndDelete` and `deleteMany`.
- **Size.** 0.5 GB holds on the order of a million log entries, which is more than v1 needs.
- **Revisit** this ADR if statistics or integrity needs outgrow what MongoDB gives. The Postgres option above is the
  recorded alternative.

## Addendum: M4 step 9 (2026-12-04)
Built in M4 step 9 (#95). Code: `server/models/*-record.ts`, `server/sync/sync.ts`, `server/routes/library.ts`.
- The collections are as in the table above. Each synced record is `{ userId, id, hlc, rev, deleted, data }`, with
  `data` absent on a tombstone. `data` is validated by the shared Zod schemas, so it's stored as one Mixed field.
  `strict: "throw"` and the indexes apply to the record envelope.
- `userId` is stored as an ObjectId, like Better Auth's own ids (approved on #93; confirmed in step 8).
- **The old `Program` model moved to the `legacyPrograms` collection** until step 11 removes it. It used to share
  the `programs` name with the new records. Its data is abandoned (ADR 0013); the user drops the old collections.
- **The public library** lives at `GET /api/library` (the 20 newest, newest first) and `POST /api/library` (publish,
  with a session). It sits beside the old `/api/programs/public` until step 11. A published copy gets a new UUID and
  keeps its field ids. *(Since M6, `GET /api/library` returns one page: `limit`, and `before` with `beforeId` for the page
  after a copy. Since #481 the app lists `GET /api/library/summaries` and loads one copy from `GET /api/library/:id`; the old
  list stays for apps that haven't updated. An author lists their own at `GET /api/library/mine`, updates one with another
  `POST /api/library` that names the same protocol, and unpublishes one with `DELETE /api/library/:id`. An update gives the copy a
  new id, so what an id stands for never changes.)*
- **Account deletion also deletes the user's published copies** (`publicPrograms` by `authorId`), so the #39 scan
  finds nothing. This was the privacy-safe choice; the user may switch it to anonymising (#122).
- **Review of step 9:**
  - **A clamped stamp is clamped again, later, if a push is retried.** It could then win over a newer edit made in
    between. So each record remembers, per device (the stamp's node), the highest clamped stamp it was sent, accepted
    or not (`clamped`). A change from that device at or below it is ignored: a device's stamps only increase, so it's
    a retry or older than the device's own later edit. Stamps within the 60 s drift are stored as sent, so comparing
    them is already deterministic. (Round 1 kept a list of the last 20 stamps; round 2 found it missed a change
    dropped within one request and could be overrun.)
  - **Two changes to one record in one request** are ordered by the stamps the client sent. Their clamped stamps can
    tie, so the stored stamp never goes backwards.
  - **A cursor beyond the user's counter** (another account's, or from before a restore) starts again from 0, as
    ADR 0020 says: "a pull reads the counter".
  - **The pull reads in batches** of 25 per collection, merged by revision, so it holds little more than one page.
  - **`POST /api/library` gets the 256 kB limit,** like `/api/sync`: a program that syncs can be published. *(Since #481 a published
    copy also has a limit of its own, [ADR 0038](0038-account-limits.md).)*
- **Step 11 (#97)** removed the old `Log`, `Program` (`legacyPrograms`) and `ProgramsList` models and the old public
  programs endpoint. The collections above are now the only ones the app writes, besides Better Auth's.

## Addendum: the memory of clamped stamps is bounded (2026-12-23, M5, [#223](https://github.com/Sebsterio/protocool/issues/223))
Step 9's `clamped` field kept one stamp per device for good, and a device gets a new node each time it is cleared. Code:
`server/sync/replay.ts`.
- **A stamp that isn't newer than the record's own is forgotten** at the record's next write. A retry of it loses by
  itself: clamping never raises a stamp, and the record's never goes back.
- **At most 32 devices per record.** Beyond that, the lowest stamp of another device goes. Then a retry from that device
  could overwrite a newer edit again. That takes more than 32 nodes with fast clocks that wrote one record and are all
  still ahead of it, plus a lost answer. The alternative, ignoring every change below a common limit, was rejected: it
  could block edits from devices whose clocks are right.
- **In one request,** when a record's newer change is clamped and ignored, an older one after it is ignored too. Before, it
  could be accepted.
