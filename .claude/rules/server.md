---
paths:
  - "server/**"
---

# Server: layout, environment and running it

- Layout: `server.ts` (entry: `.env`, MongoDB, listen); `app.ts` (`createApp`, imported by tests); `route()`
  (`route.ts`) mounts `routes/`; also `sync/`, `models/`, `auth.ts` (Better Auth, `/api/auth/*`), `owner.ts`.
- **Every write for an account** runs in a transaction that starts with `lockOwner` (`owner.ts`, #223). Otherwise it can
  outlive the account's deletion.
- **Limits** (storage, publishing, request rates, sign-in delays) are numbers in `limits.ts` only: no environment variables
  and no literals elsewhere. What an account may store and publish depends on its tier: `lockOwner` returns its
  limits. V2 brings more tiers, so never assume that all accounts share a limit ([ADR 0038](../../docs/decisions/0038-account-limits.md)).
- Root `.env` needs `MONGO_URI`, `BETTER_AUTH_SECRET` (32+ characters) and `APP_URL` (optional: `PORT`, `NODE_ENV`,
  `LOG_LEVEL`, `TRUST_PROXY_HOPS`, `MONGO_DB_NAME`, `RESEND_API_KEY` with `EMAIL_FROM` (without both, no email is sent),
  `GOOGLE_CLOUD_PROJECT`). Never read or print its values.
- `npm run client-build` (to `client/dist`), then production mode in PowerShell: `$env:NODE_ENV='production'; npm start`.
- `node scripts/smoke.mjs`: API smoke test against a running server (`BASE_URL`, default :5000); it cleans up after itself.
