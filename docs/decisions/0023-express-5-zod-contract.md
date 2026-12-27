# 0023. Server: Express 5 with a shared Zod API contract

- Date: 2026-12-03
- Status: Accepted

## Context
The API runs on Express 4 (M2 survey and issues):
- There's no global error handler. Several async handlers have no try/catch, so one bad request can crash Node (#38).
- Errors leak internals (#37).
- CORS is open, and there's no helmet and no rate limiting (#36).
- No input is validated (#33).
- Publishing needs no login (#32), because each route adds its auth middleware by hand.

[ADR 0008](0008-evolve-in-place-typescript.md) keeps an Express-style API.

Facts checked on 2026-12-03:
- **Express 5.3.0** (2026-10-09) has been stable since 2024-10-15. Rejected promises from handlers reach the error
  handler.
  - Wildcards need names (`/{*splat}`).
  - `req.query` is a read-only getter, and `req.body` is undefined until a parser runs.
  - The combined `bodyParser()` is gone ([migration guide](https://expressjs.com/en/guide/migrating-5/)).
  - path-to-regexp had ReDoS fixes in March 2026
    ([security releases](https://expressjs.com/2026/03/30/security-releases.html)).
- **Alternatives:** Hono 4.13 (typed RPC, web-standard requests) and Fastify 5.12 (schema-first). Each would change
  every route and differs from today's middleware and tests. When the evidence is close, the tiebreak favours
  mainstream tools.
- **Contract options:**
  - shared Zod schemas with a typed fetch;
  - oRPC 1.17 (OpenAPI output);
  - tRPC 11 (procedures, no native OpenAPI);
  - ts-rest, which is stale: 3.52.1 (March 2025) supports only Zod 3;
  - Hono's RPC, which would force Hono.

## Decision
- **Express 5** on Node 26, in TypeScript ([0016](0016-typescript-workspaces-shared-schemas.md)).
- **Contract.** `shared/` declares each endpoint as `{ method, path, auth, request, response }` with Zod schemas.
  - On the server, a small `route()` helper enforces `auth`, validates params, query and body, and types the
    handler. A route can't skip validation or forget its auth check.
  - **CSRF.** For unsafe methods (POST, PUT, PATCH and DELETE), `route()` also rejects a request whose `Origin` isn't
    the app's own origin (`APP_URL`, [0024](0024-auth-better-auth.md)). SameSite cookies are the first defence, and
    this is the second.
  - **Ownership.** A handler reads the user only from the session, never from the request. Every query on user data
    is scoped to that user, and only a program's author can change its published copy.
  - **No regex from input** (PRODUCT.md). An ESLint `no-restricted-syntax` rule flags `new RegExp()` with an argument
    that isn't a literal, and Zod schemas restrict ids to a strict format.
  - On the client, a typed `call()` over `fetch` replaces axios. TanStack Query and the sync service use it. The auth
    endpoints aren't in this contract: the client reaches them through Better Auth's client
    ([0024](0024-auth-better-auth.md)).
  - OpenAPI can be generated from the schemas later if it's ever needed.
- **Errors.**
  - One error handler logs the error and returns `{ error: { code, message } }`. It never includes stack traces or
    database messages.
  - Validation failures return 400 with the paths of the failing fields.
  - Unknown `/api/*` routes return a 404 in JSON, ahead of the SPA fallback (`/{*splat}`).
- **Hardening:**
  - helmet 8, with a Content Security Policy that fits the SPA;
  - `express.json` with a body size limit;
  - `trust proxy` set to the number of proxies in front of the app on Cloud Run, not `true`. With `true`, a
    client-supplied `X-Forwarded-For` would decide the IP that rate limits use. M5 confirms the count, and a test
    sends a spoofed header.
  - No CORS middleware: the app and the API share one origin, in production and in dev through the Vite proxy.
    The `cors` package goes.
- **Logs:** pino-http writes JSON lines, which Cloud Logging parses, and replaces morgan. Passwords and session
  cookies are never logged.
- **Health:** `GET /api/health` checks the database, for Cloud Run and for M5's keep-alive.

## Consequences
- **Fixed by this step:** #33 (validation), #37 (error details), #38 (crashes), #36's CORS and headers, and #32
  (publishing becomes `auth: "required"`).
- **Removed:** `body-parser`, `cors`, `morgan` (and `axios` on the client). `config` was already in M4's scope.
- **New packages,** named for M4: `helmet`, `pino` and `pino-http`.
- **Endpoints.** The sync ([0020](0020-sync-per-record.md)) and auth ([0024](0024-auth-better-auth.md)) endpoints
  replace today's log, program and programs-list routes, and their M2 tests are retired with them. The public library
  routes keep their tests, ported to the contract.
- The M2 helper that builds the app stays the only file that knows how the app is made.

## Addendum: the contract shape (2026-12-04, approved on #93)
Drafted in M4 step 7, before any handler is converted ([0028](0028-m4-integration-branch.md)). Code:
`shared/src/contract.ts` and `shared/src/endpoints.ts`.

- **One plain object per endpoint**, declared with `endpoint({ method, path, auth, request, response })`:
  - `path` is absolute (`/api/...`) and uses Express 5 syntax; each `:name` has a schema in `request.params`.
  - `auth` is `"required"` or `"none"`. With `"required"`, the handler gets the user id from the session and has no
    way to read one from the request.
  - `request` holds optional Zod schemas for `params`, `query` and `body`. With no `body` schema, a non-empty body
    is a 400.
  - `response` holds the success status and body schema only. `body: null` means an empty body. (An
    `orNoContent` flag marked the three old sync endpoints, which could also answer 204; it went with them in M4.)
  - Errors aren't declared per endpoint: every error is `ErrorBody`.
- **Errors:** `{ error: { code, message, fields? } }`. `code` is one of a closed list (`ErrorCode`). `fields` comes
  only with a validation failure and lists the failing paths, dot-joined (`fields.2.name`), at most 20, never the
  values.
- **Types:** `ParamsOf`, `QueryOf`, `BodyOf` and `ResponseOf` infer from the object. `route(endpoint, handler)` on
  the server and `call(endpoint, input)` on the client both take the same object.
- **What `route()` does, in order:**
  1. the `Origin` check on unsafe methods (403 `forbidden`; a missing `Origin` is also a 403);
  2. the session check (401 `unauthorized`);
  3. parse params, query and body (400 `bad_request` with `fields`);
  4. the handler.

  The handler receives the parsed values (and the session's user id) as its argument and returns the response body;
  it never reads `req` (Express 5's `req.query` is a getter, so the values aren't written back onto `req`). Outside
  production, the response is checked against `response.body`.
- **Today's endpoints** are declared with the shapes today's client sends. That keeps step 7's behaviour change to
  #32, #33 and #44:
  - Request objects strip unknown keys (`z.object`), because today's client sends whole objects with UI flags.
  - Old ids must match `^[A-Za-z0-9_-]{1,64}$`, which also stops #34's regex injection at the boundary.
  - Dates are ISO strings or null.
  - The new `POST /api/sync` rejects unknown keys (`z.strictObject`).
- **Changes to today's answers, as part of step 7:**
  - `POST /api/program/publish` needs a session, and the author name comes from the account (#32).
  - `POST /api/program/update` on a missing program answers `ErrorBody` `not_found` instead of an empty 404.

## Addendum: the old endpoints are gone (2026-12-04, M4 step 11)
The log, program, programs and programs-list endpoints are removed. The contract lists health, `POST /api/sync`,
`GET /api/library` and `POST /api/library`; auth is Better Auth's own endpoints under `/api/auth/*`, outside the contract.

## Addendum: requests name their account (2026-12-22, M5, [#222](https://github.com/Sebsterio/protocool/issues/222))
Tabs share the session cookie, so after an account change in one tab, another tab's requests carry the new session.
- **`x-protocool-account`** (`ACCOUNT_HEADER` in `shared/src/contract.ts`) holds the id of the user a request is meant for.
  The client's `call()` requires it, by type, for every `auth: "required"` endpoint.
- **`route()` checks it** right after the session check: a missing header is 400 `bad_request`, and another user than the
  session's is 409 `conflict`. Nothing was done in either case.
- **The session stays the only authority.** The header can only cause a refusal; a handler still gets the user from the
  session.
- **On a 409** the client stops its automatic sync, keeps the outbox, and looks its session up again.
- Sign-out and account deletion make the same check ([0024](0024-auth-better-auth.md)).

## Addendum: what the log keeps (2026-12-23, M5, [#223](https://github.com/Sebsterio/protocool/issues/223))
From the 2026-12-11 audit (A5-05). Code: `server/logger.ts`.
- **A request:** its id, method and path. No headers, no client IP, no query string. **An answer:** its status.
  A request whose client went away has none. On Cloud Run also the request's trace id (#29): 32 hexadecimal characters
  from `X-Cloud-Trace-Context`, and nothing else of that header.
- **An error:** its type, codes, stack frames and causes. Its message is kept only for the errors our own code throws and
  for failed connections. Others can quote data: MongoDB and Mongoose the record, and the JavaScript engine the full URL.
  So don't put request data in the message of an `Error`.
- Redaction stays, as a second net.

## Addendum: other bodies, and deleted accounts in the log (2026-12-25, [#423](https://github.com/Sebsterio/protocool/issues/423))
- **A body that isn't JSON gets 415** from `route()` too, not only from the auth endpoints.
- **The deletion of an account is logged with its user id** ("Account deleted"). After a restore, it
  tells which accounts to delete again (`scripts/restore-test.sh`). "Password replaced" (#472) does the same for a new
  password. No other line names an account. M7's privacy policy must name it.
- **A request without an answer after 25 seconds gets a 503.** What it was doing may still go through.
