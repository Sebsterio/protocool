# 0038. Limits on what one account can use

- Date: 2026-12-23
- Status: Accepted (the numbers are provisional)
- Builds on: [0020](0020-sync-per-record.md) and [0021](0021-database-mongodb.md) (sync and its data),
  [0023](0023-express-5-zod-contract.md) (errors), [0024](0024-auth-better-auth.md) (Better Auth's own limits)

## Context
Better Auth limits only its own routes. Before the public deploy, one account could fill the 512 MB of the free database
with records or published copies, or take over the public library ([#134](https://github.com/Sebsterio/protocool/issues/134)).

## Decision
The numbers are in `server/limits.ts`.

| What | Limit per account | Answer beyond it |
|---|---|---|
| Synced data | 20 MB | 400 that names the changes that don't fit |
| Published protocols (user, 2026-12-25) | 5 at the same time; 10 publications and updates in 24 hours | 403, 429 |
| Size of a published copy (user, 2026-12-25; in `shared/src/sync.ts`, because the client checks it too) | 40,000 characters of JSON | 400 |
| Requests to our endpoints that need a session | 300 per minute | 429 |

- **Synced data is limited in bytes, not in records.** An entry takes about 100 bytes to several kB, so a number of
  records that suits real use would allow far more data. Ten entries a day for five years take about half of 20 MB.
- **What counts:** a record's data, its memory of clamped stamps (0021), and 300 bytes for its other fields and its indexes.
  So deleted and tiny records count too. The sum is kept in the user's `syncCounters` document, in the push's transaction.
- **A change that doesn't make its record bigger always fits,** and deletions in a request are taken first. So a full
  account can always be emptied.
- **A change that doesn't fit is refused by name,** like an invalid one. The client keeps it on the device, sends the
  others, and tries it again at its next start. When a full account deletes a record the server never stored, the deletion
  is ignored.
- **Rare cases, in a full account only, are accepted:** a device whose clock is more than a minute fast adds about 60 bytes
  to a record with each edit, so an edit of the same size can be refused. An old edit can win over a newer one, or show on
  some devices only, but that takes a further coincidence of clocks or of unsent edits (details in
  [#309](https://github.com/Sebsterio/protocool/pull/309)).
- **Publishing is counted after `lockOwner`,** so requests at the same time can't pass the limit together.
- **Requests are counted in memory.** It costs no database write, but each server instance counts for itself and starts
  over with it. What an account can store doesn't depend on it.

## Consequences
- An account that reaches 5 has to unpublish one first ([P-36](../spec/protocols.md)). One that had more keeps them.
- The sync panel says that changes were refused, not that the storage is full.
- A person with several accounts can use more: sign-up is limited only per IP address.
- The library showed the 20 newest copies, so one account could fill it within two days. That belongs to the hardened
  public library on the roadmap. *(2026-12-24: it now loads 20 at a time (P-9). 2026-12-25: with 5 per account, one account can't fill its first page either.)*

## Addendum: reading without an account (2026-12-25, [#423](https://github.com/Sebsterio/protocool/issues/423))
Provisional numbers, in `server/limits.ts`.
- **Requests to the public library,** signed in or not: 120 per minute and IP address (for IPv6, per /64 network). People
  on one network can share an address.
- **A page of the library ends at 250,000 characters,** however few protocols that is.
- **The server keeps the first page for 10 seconds,** so many readers cost one read.
- **Later that day ([#481](https://github.com/Sebsterio/protocool/issues/481)):** the list has only summaries (name, author, date, and
  each target's name and icon), and a protocol is loaded when it is opened. A page is about a tenth of the size, so the
  limit of 250,000 characters is only for apps that haven't updated and still ask for whole protocols. The first page is
  kept for a minute now, and a browser may keep an opened protocol for a minute.

## Addendum: where the limits live, and tiers in v2 (2026-12-25)
Decided by the user:
- **The limits stay in one file in the repo,** `server/limits.ts`. A change is reviewed, tested and in git's history, and
  goes live with a release. Considered and not chosen: environment variables (each release resets them to what
  `release.yml` lists, and they can't differ per account), numbers in the database, and an admin dashboard (it needs an admin role,
  stronger sign-in and a log of changes, for a few changes a year).
- **V2 brings several tiers** with different limits.
- **An unlimited tier now,** for the user's own accounts. Which accounts have it is only in the database, not in the repo.

Claude's proposals for the tiers, provisional:
- The tier sets what an account may store and publish. Request rates, sign-in delays and the sizes the client checks stay the same for everyone.
- `limits.ts` has the numbers of each tier (`TIERS`). The account has only the tier's name, in the field `tier` of its `user`
  document. No request can set it. An account without one, or with an unknown one, has the standard limits.
- "Unlimited" means no limit on storage and publishing. The 512 MB of the free database are still shared by everyone.
- When a limit drops, an account keeps what it has and can't add more.

## Addendum: updating and unpublishing (2026-12-25, [#481](https://github.com/Sebsterio/protocool/issues/481))
Decided by the user: 5 published at the same time instead of 50 in total, together with update and unpublish in v1.
- **Publications and updates share one daily limit,** in the user's `publishCounters` document: the times of the last 24
  hours. Counting the copies, as before, would give a publication back with each unpublish, and updates have no copy of
  their own. Account deletion deletes it.
- **An update keeps the protocol's place in the list** (`publishedAt`), so nobody updates to be seen.
- **The app sends the private protocol's id** (`protocolId`), which tells the server what to update. Nobody else gets to see it. A
  publication that is tried again after a lost answer finds its copy, so it makes no second one and isn't counted. Two
  copies of one protocol can't be made at the same time: both requests wait for `lockOwner`.
- **An app that hasn't updated yet** sends no `protocolId`, so each of its publications is a new copy, within the same limits.
- **Unpublishing works at every limit, and while publishing is switched off** ([0041](0041-emergency-switches.md)).
