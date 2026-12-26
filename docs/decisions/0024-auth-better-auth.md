# 0024. Auth: Better Auth with cookie sessions, and password reset by email

- Date: 2026-12-03
- Status: Accepted, amended 2026-12-22, 2026-12-23 and 2026-12-26 (see the amendments and addenda)

## Context
Today's auth (M2 survey and issues):
- JWTs never expire. They're sent in an `x-auth-token` header and kept in localStorage, where any injected script can
  read them.
- Passwords use bcryptjs with 10 rounds.
- There's no rate limiting (#36), and login reveals whether an account exists (#37).
- Deleting an account leaves its data behind (#39).
- There's no password reset.

PRODUCT.md sets a security baseline (tokens expire, login and registration are rate-limited) and GDPR basics. Local
mode needs no account at all.

Facts checked on 2026-12-03:
- **Better Auth 1.7.29** (MIT). Auth.js joined Better Auth in September 2025
  ([blog](https://better-auth.com/blog/authjs-joins-better-auth)). Lucia is deprecated; its last release was in
  October 2024.
  - **Express:** the handler mounts before `express.json()`, at `/api/auth/{*any}` on Express 5
    ([docs](https://better-auth.com/docs/integrations/express)).
  - **Passwords** are hashed with scrypt by default, which Node supports natively. Argon2id can be plugged in through
    a documented hash and verify hook ([docs](https://better-auth.com/docs/authentication/email-password)).
  - **Rate limits** are per IP; sign-in allows 3 requests per 10 s. The counters can be stored in memory, in the
    database or in secondary storage ([docs](https://better-auth.com/docs/concepts/rate-limit)).
  - **`deleteUser`** is off by default. Its `beforeDelete` hook can clean up data or abort the deletion
    ([docs](https://better-auth.com/docs/concepts/users-accounts)).
  - **Its MongoDB adapter** uses transactions. Its `migrate` command reportedly supports only the Kysely adapter
    (research brief, not checked).
- **Resend's free tier**, one candidate email provider: 100 emails a day and 3,000 a month (research brief; check
  in M5).

Options considered:
- Better Auth;
- our own sessions with Argon2id and express-rate-limit, about 200 lines to own;
- hardened JWTs with refresh tokens, rotation and revocation, which have more moving parts than sessions for a
  same-origin app.

## Decision
- **Library:** Better Auth with email and password, mounted at `/api/auth/{*any}` before `express.json()`.
- **Sessions** live in MongoDB, through Better Auth's MongoDB adapter.
  - The cookie is httpOnly, Secure and `SameSite=Lax`, on the app's own origin.
  - Sessions expire and refresh while in use. M4 sets the exact durations.
  - Better Auth's origin check allows only the app's origin.
- **Passwords:** Better Auth's default, scrypt.
- **Rate limits:** Better Auth's built-in limiter, with **database storage**, so the limits hold across Cloud Run
  instances and restarts.
  - Better Auth reads the client IP itself and doesn't use Express's `trust proxy`. Its IP-header settings are
    configured to match the proxy chain in front of Cloud Run ([0023](0023-express-5-zod-contract.md)), so a spoofed
    `X-Forwarded-For` can't dodge the limits.
  - A test sends a spoofed header and checks that it can't.
- **Configuration:** `BETTER_AUTH_SECRET` replaces `JWT_SECRET`, and `APP_URL` is the app's public origin. That
  origin is Better Auth's base URL, its trusted origin, and the origin `route()` checks. It differs per environment:
  - :3000 in dev, behind the Vite proxy;
  - :5055 in the e2e tests;
  - each preview's tagged URL in M5.
- **Password reset by email is in v1**, through Better Auth's reset flow and a free email provider. It's built in
  **M6**, together with the email provider (user decision, 2026-12-03). So M5's first deploys have no password
  reset. There's no email verification at sign-up. *(Reset moved to M7: see the 2026-12-23 amendment.)*
- **Account deletion is built in M4** and asks for the password. `beforeDelete` clears our collections in one
  transaction, and Better Auth then deletes its own documents ([0021](0021-database-mongodb.md)). #39 moves from M6
  to M4. *How it deletes: superseded by the last addendum (#223).*
- **The user record** is Better Auth's (name and email), with one additional field reserved for a plan or
  entitlements. It isn't built.
- **Gating.** The feature check `can(user, feature)` (PRODUCT.md) sits beside the session middleware on the server.
  It is built with the first paid feature.
- **On the client,** Better Auth's own client handles sign-in, sign-up and deletion, and reads the session. Those
  endpoints sit outside the `shared/` contract of [0023](0023-express-5-zod-contract.md). Local mode works without a
  session.

## Consequences
- **Removed:** `jsonwebtoken`, `bcryptjs`, the `x-auth-token` header, the custom auth middleware and routes, and the
  token in client storage.
- **Fixed in M4:** #36's token and rate-limit parts, #37 for sign-in, and #39. Password reset meets #37 in M7.
- **Account enumeration.** Sign-up with an email that's already taken can only be answered without revealing that
  through email verification, which v1 doesn't have. So sign-up is the one exception to PRODUCT.md's "never reveal
  which accounts exist", softened by the rate limits. The close-out updates PRODUCT.md to match.
- **New packages,** named for M4: `better-auth` and its MongoDB adapter (M4 confirms the package name).
- **To verify in M4:**
  - that Better Auth creates its MongoDB collections without `migrate`;
  - that rate-limit database storage works on MongoDB.
- **An external account.** The email provider needs one, which the user creates and approves in M7
  ([0006](0006-budget-free-tiers.md)). Its tests use a sender that logs the email instead of sending it.
- **Version risk.** Better Auth is young and fast-moving: the lockfile pins it, and the auth setup lives in one
  server module, so swapping it later stays local.

## Addendum: what M4 step 8 found (2026-12-04)
Built in M4 step 8 (#94) with Better Auth 1.7.29. Code: `server/auth.ts`. The "to verify" items above:
- **Package:** the MongoDB adapter is `@better-auth/mongo-adapter`, a dependency of `better-auth`, imported as
  `better-auth/adapters/mongodb`. It needs the `mongodb` driver as a peer, so the server depends on `mongodb` directly,
  at the version Mongoose uses (7.9). The adapter shares Mongoose's client, which enables its transactions.
- **No `migrate` needed:** the first sign-up creates `user`, `session`, `account`, `verification` and `rateLimit` (a
  test on an empty database).
- **Ids:** `user._id` is an ObjectId, and so are `session.userId` and `account.userId`. The API returns the id as a
  24-hex string, as #93's design assumed (ObjectId in storage, a string in code and on the wire).
- **Rate limits in MongoDB work:** `rateLimit` holds one document per `<ip>|<path>` key. Sign-up and sign-in get 429
  from the 4th request in 10 s (Better Auth's default rules). The limit holds across app instances.
- **Client IP:** Better Auth reads only `x-protocool-client-ip`. `app.ts` overwrites that header with Express's
  `req.ip` (`TRUST_PROXY_HOPS`) on every request. A spoofed `X-Forwarded-For` or a client-sent copy of the header can't
  change the key (tests).
- **Session durations:** Better Auth's defaults. A session lasts 7 days, is refreshed once a day while in use, and the
  cookie's Max-Age is 604800.
- **Cookie:** `better-auth.session_token`, httpOnly, `SameSite=Lax`, `Path=/`. It's `Secure` and named
  `__Secure-better-auth.session_token` exactly when `APP_URL` is https (`useSecureCookies` follows the URL, not
  `NODE_ENV`, because e2e runs production on http).
- **Origin check:** Better Auth skips it by default when `NODE_ENV` is `test` or `TEST` is set (Vitest sets both).
  `advanced.disableOriginCheck: false` is set explicitly, so the check behaves the same in every environment.
- **Account deletion:** Better Auth accepts a deletion with a fresh session and no password. A `before` hook requires
  the password. `beforeDelete` clears our collections in one transaction (a test forces a failure and sees a
  rollback). A scan of every collection then finds neither the user's id nor their email (#39). A published program
  keeps its author's display name; that's #122, for step 9's model.
- **Sign-up with a taken email** answers 422 `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL` (the accepted exception above).
  Sign-in answers 401 `INVALID_EMAIL_OR_PASSWORD` both for an unknown email and for a wrong password (#37).
- **Logs:** Better Auth's own messages go through pino at warn level and above, as message text only.
- **Hardening from the step 8 review:**
  - `app.ts` forwards only the five paths the app uses (`AUTH_PATHS`: sign-up, sign-in, sign-out, get-session,
    delete-user). Better Auth writes a rate-limit row for every request it sees, so any other path gets our JSON 404, including a used path in another case or with a trailing slash.
  - Bodies are JSON within the API's 100 kb limit (413), and a non-JSON body gets 415. Better Auth itself reads any
    size.
  - A display name is at most 100 characters as sent (Better Auth stores it untrimmed) and isn't only whitespace.
    Better Auth checks only that it's a string.
  - `/delete-user` is limited to 3 per 10 s, like sign-in, because it checks a password.
  - `onAPIError.throw`: errors that aren't Better Auth's own reach our error handler, so they get pino logs and the
    JSON 500.
  - `afterDelete` runs `deleteUserData` again, which catches a row another session wrote in between. If Better Auth's
    deletion fails after ours, the data is gone but the account stays; deleting again completes it. `afterDelete` is
    best effort: its failure is logged, and the deletion still answers 200. *Superseded by the last addendum (#223).*
  - Sign-out that fails (offline, server error) keeps the user signed in with an error. The httpOnly cookie can only
    be ended by the server.

## Amendment (2026-12-22): what account deletion promises
Decided by the user when planning M5
([#224](https://github.com/Sebsterio/protocool/issues/224), from the 2026-12-11 audit's A5-03 and A5-04).

- **Deleted:** everything the account owns on the server (the account and its sessions, its synced data, its published
  protocols), and the data on the device that asked for the deletion. If clearing that device fails, it can be retried.
- **Kept, and the app says so before the user confirms:**
  - other devices keep their local copy until it is cleared there;
  - the display name stays in the sources of protocols that other people already imported (P-14), and shows again if
    they republish them.
- Clearing other devices when they reconnect, and removing the name from copies, can be added later.

[#223](https://github.com/Sebsterio/protocool/issues/223) builds this, including the text. The privacy policy (M7)
must make the same promise.

## Addendum: sign-out and deletion are bound to their account (2026-12-22, M5, [#222](https://github.com/Sebsterio/protocool/issues/222))
- **The `before` hook** in `server/auth.ts` compares the account header of [0023](0023-express-5-zod-contract.md) with the
  session's user for `/sign-out` and `/delete-user`, with the same 400 and 409. Without a session, Better Auth gives its own
  answer.
- **The hook reads the session itself** (the signed cookie, then `internalAdapter.findSession`). Better Auth's
  `getSessionFromCtx` answers "no session" when the database fails, and that would skip the check. Look at this again
  when bumping Better Auth.
- **Log out always asks the server,** also when another tab has already cleared the device: that doesn't prove that the
  session has ended, and a session left behind would sign the user in again on the next load.
- **On the device,** both clear only the data of the account they were started for ([0022](0022-state-dexie.md)).

## Addendum: the order of writes and deletion (2026-12-23, M5, [#223](https://github.com/Sebsterio/protocool/issues/223))
Replaces M4's `beforeDelete` and `afterDelete` pair, which a write admitted before the deletion could outlive (audit
A4-04). Code: `server/owner.ts`.
- **The account's `user` document is the guard.** Every transaction that writes something an account owns updates it first
  (`lockOwner`, the field `ownerWrites`). MongoDB lets only one of two transactions that write one document commit. So a
  write commits before the deletion, which then deletes it, or finds no account and gets 401. **A new endpoint that
  writes for an account must do the same.**
- **The deletion is one transaction** over Better Auth's `user`, `session` and `account` collections and ours. If it fails,
  everything stays, so there is no half-deleted account to resume. After it has committed, the request can still fail (a lost
  answer, or a step of Better Auth's own): the account is gone then, and the client has to find out.
- **A sign-in at the same time:** a hook on new sessions writes to the `user` document too. So it waits for a deletion under
  way, then removes the session and answers 401. If that check itself fails, the sign-in or sign-up stands.
- **Sessions store no IP address and no user agent.** The app uses neither.
- **On the device:** the signed-out Account page offers **Clear this device** while the device holds an account's data.
  This is the retry when clearing fails, and it clears the other devices of a deleted account. Like Log out (#36), it does
  nothing until the server confirms that the session is over: a session that goes on would bring the data back. When the
  answer to a deletion is lost, the app looks the session up and says what it knows. It never clears the data by itself
  then, because the session may only have expired.
- Look at `owner.ts` again when bumping Better Auth: it names its collections, and relies on its deletion accepting that
  they are already empty.

## Amendment (2026-12-23): password reset moves to M7
Decided by the user when planning M6. Password reset and the email provider's account move from M6 to M7, after the
domain: Resend, the candidate provider,
[only sends to the account's own address](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain.md) until a
domain is verified. Until then, a forgotten password can't be reset. The user expects no active users before v1.

The privacy policy moves to M7 too (user, 2026-12-24), because it names the email provider. The feature check
`can(user, feature)` waits for the first paid feature: until then nothing would use it (proposed by Claude).

## Addendum: passwords, sign-in and sessions (2026-12-25, [#423](https://github.com/Sebsterio/protocool/issues/423))
Claude's provisional choices, from the audit of 2026-12-25. Code: `server/auth.ts`, `server/sign-in-limit.ts`.
- **After 10 wrong passwords in a row** for one address, each further attempt has to wait, from 5 seconds up to a minute.
  The wait is short on purpose, so that nobody can lock an owner out.
- **A browser that has signed in is counted apart** from everyone else, so a stranger's attempts don't keep the owner
  waiting there. It has the cookie `protocool.known-browser`: the account's id and a hash that depends on the password,
  signed. It stays for 400 days, also after a log out. A new password or the deletion of the account ends it. M7's privacy
  policy must name it.
- **Refused at sign-up and as a new password:** the most common ones (`server/common-passwords.ts`) and the user's email
  address. Existing passwords aren't checked. Sign-up also refuses an image, and an address over 254 characters.
- **A name** must have visible characters, and none that turn the text around. Names that exist already stay.
- **Renewal:** "refreshed once a day while in use" (above) holds only when the client looks the session up. It does so at
  each start, and after 12 hours of syncing in an app that stays open. A sync itself doesn't renew the session.
- **`/change-password` and `/revoke-other-sessions`** are forwarded too, and bound to the account like the deletion. A
  new password needs the old one, and wrong ones count together with those for the deletion. It always ends every other
  session; the browser that sent it gets a new one.
- **A sign-in at the same time** with the old password loses its session. It looks at the password again once its session is
  stored, and the change removes the other sessions again after its transaction. Of two changes at once, the last wins.
- **When the answer to a change is lost,** the app says that the password may be changed, as with a deletion.

## Addendum: limits per network and browser (2026-12-25, [#481](https://github.com/Sebsterio/protocool/issues/481))
Decided by the user: strict limits for creating accounts, and mild ones for logging in that block only the network that made
the wrong tries. The numbers are in `server/limits.ts`, the code in `server/sign-in-limit.ts`. A network is an IP address, or
a /64 for IPv6.
- **Logging in:** 5 wrong passwords for one account from one network are free, 5 more have to wait a minute each, and then that
  network is blocked for 24 hours, for that account only. A right password starts it over, and so does a day without an
  attempt. The delay of the last addendum stays, for guesses from many networks.
- **A known browser** isn't blocked: it has only that delay. There is no password reset yet, so a block could lock an owner
  out for good.
- **Creating accounts** (the numbers are Claude's proposal): 3 are free, then the wait is 1 minute, 10 minutes, 1 hour and
  24 hours. It counts per network, and per browser on any network. A day without a new account starts it over.
- **An address that is taken counts as a new account of the network,** not of the browser, so this also limits asking which addresses have one. A form that is
  refused for another reason doesn't count.
- **The cookie `protocool.sign-ups`** names the browser with a random id, for a day. Clearing the cookies resets that count, but
  not the network's. M7's privacy policy must name it.
- **What is stored** (`networkAttempts`): hashes, not IP or email addresses, for a day after the last attempt.
- **Accepted:** people behind one address (a gym, a mobile provider) share the limit, so a fourth person who signs up there
  within a day can have to wait. A stranger there who types 10 wrong passwords for an account also blocks its owner on that
  network, except in a known browser. Someone who holds a large IPv6 block has many /64 networks, so many free accounts:
  confirming the email address (#468) is what stops that. Better Auth's own limit of 3 in 10 seconds stays.
- **The machine the server runs on** isn't counted for new accounts, so that development goes on.

## Addendum: confirming the address, and password reset (2026-12-26, [#468](https://github.com/Sebsterio/protocool/issues/468))
Decided by the user: only a confirmed email address may receive a password reset link. The rest is Claude's proposal. What
the user sees is in A-37 and A-38 of [the spec](../spec/general.md), the numbers in `server/limits.ts`, the sender in
`server/email.ts`.
- **Provider:** Resend, called with `fetch`, so without a package. Without `RESEND_API_KEY` and `EMAIL_FROM` (previews,
  development) the server sends nothing and answers 503 to what needs an email. The rest works.
- **Confirming needs a session of the account.** Otherwise the owner of a mistyped address could confirm it, ask for a new
  password and take over the account. The price is one more log in where the link opens in another browser, as on an iPhone
  with the installed app. So `/confirm-email` is our own endpoint. It takes Better Auth's token in the body, because its own
  takes it from the URL, which the hosting logs. The links in the emails have it in the fragment, for the same reason.
- **A reset** ends every session, every other link and the counts of wrong passwords. A password changed on the Account page
  ends the links too. Only a hash of a link's token is stored, and the database deletes it an hour later.
- **No answer tells whether an address has an account (#37).** The answer to a request takes 5.5 seconds each time, longer
  than the slowest email may take. When the email can't be sent, only the log says so. Sign-up remains the exception.
- **Limits:** for one address, waits that stay at an hour or less for resets, because a stranger can ask for anyone's, and
  that grow to a day for confirmations. For one network, 5 reset requests are free. For all accounts, 55 confirmations and
  40 resets a day, below Resend's 100.
- **Accepted:** someone with several confirmed accounts and networks can use up the resets of a day. A limit per address and day
  would instead let a stranger block one owner, which is easier. Someone who signs up with another person's address keeps
  that person from using it, as before.
- **Look again** when Better Auth is updated: the hooks rely on the paths, the form of its confirmation token, and the
  `verification` collection, whose `value` is the user's id.
