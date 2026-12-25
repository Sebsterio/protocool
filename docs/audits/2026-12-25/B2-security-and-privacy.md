# B2 · Accounts, security and privacy

The account boundary is sound. I found no way for one account to read, change or publish as another, and the fixes from
the 2026-12-11 audit (A5-01 to A5-05) hold. Only the five auth endpoints that the app uses are reachable, and every kind
of answer carries the security headers. What is left concerns availability (reading the public library can probably stop
the server), what users can do to protect an account (almost nothing after sign-up), and the privacy groundwork for M7.
Nothing here is high severity.

The details of B2-01, B2-03 and B2-08 were added on 25 December, once the release with their fixes (#431) was live.
Of B2-01, the use of the database's transfer is slowed down, not ruled out ([README](README.md#what-came-of-it)).

## Findings

### B2-01 · Anonymous reads of the public library have no limit and can use up the server's memory

**Medium · Reproduced (memory measured locally, not on Cloud Run) · effort M**

`GET /api/library` needs no session and has no rate limit: only endpoints with a session are counted
(`server/route.ts:84`). Each answer holds up to 21 whole protocols (`shared/src/endpoints.ts:37`,
`server/routes/library.ts:39`), with no cap in bytes, unlike a sync page.

- I published 20 protocols of about the largest valid size from two new accounts, which the limits of ADR 0038 allow in
  one day. One list answer was then 3.1 MB (2.1 MB compressed).
- 80 requests at once from one address were all answered 200, and the server's memory rose from 155 MB to 654 MB (the
  test process, with its heap capped at 256 MB, my estimate for a container of that size). Production has 512 MiB, a
  concurrency of 80 and one instance (`.github/workflows/release.yml:123`). Google terminates an instance that exceeds
  its limit, so sync, sign-in and the library would fail for everyone until it restarts, and it can be repeated.
- About 3,200 such requests read 10 GB from the database, the weekly transfer of a free Atlas cluster. Beyond that,
  Atlas throttles it. The `max-age` of a minute helps only a browser that asks again.

With today's small protocols a page is far smaller, so this takes a deliberate attacker, but one with little effort. ADR
0038 accepts that one account can fill the first page; it doesn't mention these effects.

**Fix:** cap a page in bytes, as the pull does (or list summaries and fetch a protocol when it is opened), keep the
first page in the server's memory for a minute, and limit anonymous requests per address.

### B2-02 · A user can't change their password or end a session on another device

**Medium · Reproduced · effort M**

Log out ends only the session of that browser. After it, a second sign-in of the same account still synced (200). Better
Auth's `change-password`, `revoke-other-sessions`, `revoke-sessions` and `list-sessions` answer 404, because
`AUTH_PATHS` leaves them out (`server/auth.ts:30-36`). A session lasts 7 days and is renewed while in use, so whoever
has a lost phone, or a password that leaked, stays in for good. The only remedy is to delete the account.

The Account page offers **Manage account**, which asks for the old and a new password, name and email. It says "Feature
currently unavailable", but **Done** is enabled and does nothing
(`client/src/containers/account/components/auth-form/auth-form.tsx:114`, `auth-form.container.tsx:34`). M7 plans the
password reset; I found no plan for changing a password or for signing out elsewhere.

**Fix:** forward `/change-password` with `revokeOtherSessions`, add it to `ACCOUNT_BOUND_PATHS`, and offer "Log out
everywhere". Until then, remove the form.

### B2-03 · Guesses at one account's password are limited only per address, and the weakest passwords are accepted

**Medium · Reproduced · effort M**

Better Auth's limit counts per address and path: 3 in 10 seconds, or about 26,000 a day from one address. Nothing counts
the failures of an account. 150 wrong guesses at one account from 150 addresses were all checked, and the right password
then signed in. IPv6 is counted per /64, so eight /64 networks of one /56, which one home connection can have, got eight
separate limits. `12345678`, `password` and `aaaaaaaa` are accepted at sign-up (`server/auth.ts:120`, only the default
minimum of 8). NIST SP 800-63B-4 asks for at most 100 failures in a row per account and a list of refused passwords. ADR
0024 chose limits per address on purpose, but doesn't discuss this case.

**Fix:** count failures per email too, in the `before` hook, with a growing delay rather than a lock (a lock would let
anyone shut a user out). Refuse the most common passwords from a small local list.

### B2-04 · The privacy policy needs answers that the app doesn't have yet

**Medium · Partly reproduced · effort M**

M7's outline has one line, "A privacy policy" (`docs/ROADMAP.md:96`), and PRODUCT.md expects EU users
(`docs/PRODUCT.md:57`). Missing or undecided today (this is a checklist, not legal advice):

- **A copy of one's data:** there is no export, in the app or by hand.
- **Correction:** name and email can't be changed (`/update-user` and `/change-email` answer 404). The name is public on
  each published protocol.
- **Removing one published protocol:** only by deleting the account. Unpublish is known and set for v2 (#326), so the
  policy needs a contact who removes one by hand. The same contact can take reports about others' protocols: the library
  has no way to report one.
- **How long things are kept:** backups for 30 days, so also those of a deleted account (`scripts/setup-gcp.sh:315`).
  Rate-limit rows hold the IP address and go only when a later request from a known address cleans up. A session that
  expires and is never used again is never deleted (no expiry index on `session`).
- **Google's own logs:** the app logs no IP address, but Cloud Run writes a request log by itself, which can't be turned
  off there. Check in the console what it holds and for how long.

**Fix:** decide each point before writing the policy. A JSON export of the local database is small, because the device
has all of it. Add an expiry index to `session` and `rateLimit`.

### B2-05 · The defaults for M7's password reset would leave old sessions open and log the token

**Low · Read only (the logged path was reproduced) · effort S**

Not a fault today, as the reset isn't built. In the installed Better Auth 1.7.29:

- Sessions survive a reset unless `revokeSessionsOnPasswordReset` is set. That matters more here because sign-up doesn't
  verify the email: someone can register another person's address, and stay signed in after the owner resets it.
- The emailed link has the token in its path (`/api/auth/reset-password/<token>`). `serializeRequest` removes only the
  query string (`server/logger.ts:29`), so the token would be logged while it is still valid. Link to a page of the app
  instead, with the token in the URL's fragment.
- Reset rows are in `verification`, which `deleteAccount` doesn't clear (`server/owner.ts:20`).
- If the new domain puts another proxy in front, `TRUST_PROXY_HOPS` must change with it. `release.yml` doesn't set it,
  and with the wrong number all users share one sign-in limit.

**Fix:** put these four points into the M7 epic (#31).

### B2-06 · After a restore, deleted accounts come back and nothing says which ones

**Low · Read only · effort S**

The restore steps say "Accounts deleted since then come back: delete them again" (`scripts/restore-test.sh:26`). Nobody
can: the deletion removes every trace, and the log has only the path and status of the request, without an account. The
restored `session` collection also revives sessions that were ended since the backup, if they haven't expired.

**Fix:** log the user id (nothing else) when an account is deleted, and keep that log for at least the backups' 30 days.
Add "delete the collection `session`" to the steps.

### B2-07 · A public author name can be invisible or reversed

**Low · Reproduced · effort S**

The name rule refuses only U+0000 to U+001F and lone surrogates (`shared/src/sync.ts:67-80`, `server/auth.ts:53`).
Accounts named with a single zero-width space, a blank Braille or Hangul character, or a right-to-left override were
accepted and could publish. The library then shows "By , published …", or text that runs backwards. Protocol names use
the same rule. React escapes all of it, so this misleads but runs nothing.

**Fix:** in single-line strings, refuse format characters except the joiner that emoji need, and ask for one visible
character. Existing records must stay valid for sync, so apply it to new names and to publishing only.

### B2-08 · Sign-up stores fields and sizes that the app has no use for

**Low · Reproduced · effort S**

Sign-up accepted an `image` of 90,000 characters, which the app never uses, and an email address of 85,464 characters.
Both are stored outside the account's 20 MB limit. The `before` hook checks only the name (`server/auth.ts:177-208`).
PRODUCT.md asks to validate every input and to collect only email and name.

**Fix:** in the same hook, refuse `image` and an email over 254 characters.

### B2-09 · A refused callback URL is written to the log in full

**Low · Reproduced · effort S**

Better Auth puts the address into its message, and the logger passes messages on (`server/auth.ts:218`). A sign-in with
a foreign `callbackURL` of 50,000 characters left a log line of 50 kB, with the query string and the email address that
I had put into it. ADR 0023's addendum says that neither query strings nor request data are logged. The app never sends
this field, so only a crafted request does it.

**Fix:** for messages that match `REFUSAL`, log only the part before the colon.

## Checked and sound

- **Endpoints:** I called all 30 paths that Better Auth defines, with GET and POST, plus variants (case, trailing slash,
  encoded and double slashes, `..`). Only the five in `AUTH_PATHS` answer; the rest are 404.
- **Ownership:** a push or deletion with another account's record id touches only one's own data. A session with another
  account's header gets 409. A request without `Origin` gets 403.
- **Deletion races:** in 25 rounds, a deletion ran against 4 publishes, 4 syncs and 3 sign-ins at once. No document of
  the account was left in any collection, and every old session was dead.
- **Limits per address:** they hold under parallel requests. A forged `X-Forwarded-For` or client-IP
  header changes nothing. One hop is right for Cloud Run (tested in #29).
- **Enumeration:** sign-in takes the same time for a known and an unknown email (median 122 and 119 ms). Sign-up shows a
  taken email, which PRODUCT.md accepts.
- **Input:** operator objects, unknown keys, `__proto__`, icon URLs and deeply nested JSON are refused. Emails built to
  slow a regex took under 80 ms.
- **Headers:** CSP, `nosniff`, HSTS and frame protection are on pages, files, API answers, Better Auth's answers and 400
  to 415 errors. No CORS header. `get-session` is `no-store`. Its body holds the session token, which is useless without
  the cookie's signature (401).
- **Browser:** no `/api` answer is in the service worker's cache. After logging out in another tab, a page restored by
  Back showed the old name for a moment, then cleared itself. No raw HTML or user-supplied URL is rendered.
- **Packages:** I found no published advisory that covers Better Auth 1.7.29 (the November 2026 fixes came in 1.7.16).
  The changes up to 1.7.32 in the parts the app uses are not security fixes.
- **Accepted on purpose:** several accounts per person (ADR 0038), P-32 and the sources as a courtesy (ADR 0032), old
  headers from the service worker (A-17), names in others' copies (ADR 0024).

## Not checked

- Production, previews, and the settings in Google Cloud, Atlas and GitHub. The memory limit was compared with Google's
  documentation, not triggered.
- Advisories of packages other than Better Auth, beyond the `npm audit` of the baseline.
- Safari and Firefox. Better Auth's code outside the paths that the app uses.
- Whether the privacy points in B2-04 meet the law: that needs someone qualified.
