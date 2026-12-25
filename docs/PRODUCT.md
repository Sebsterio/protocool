# Product: Protocool

These requirements come from the discovery interview on 2026-12-02. The user is the source of intent, so update this
file when intent changes, and record the reasoning behind each change in an ADR ([decisions](decisions/README.md)).

## Vision
A local-first workout tracker that shows at a glance what you trained and how recovered each part is. It is built as
a production-quality, open-source (MIT) portfolio piece: something clients can use and also read.

## Priorities
1. **Showcase first** ([ADR 0001](decisions/0001-showcase-first.md)). Code quality, architecture, tests, a clean PR
   history and a polished demo matter more than feature count.
2. **Free for everyone in v1** ([ADR 0004](decisions/0004-monetization-deferred.md)). Monetization may come later;
   see the constraints below.
3. **$0 running cost** until real users exist ([ADR 0006](decisions/0006-budget-free-tiers.md)).

## Behaviour and domain terms
The functional spec in [docs/spec/](spec/README.md) is the source of truth for what the app does. Its
[concepts and naming](spec/general.md#concepts) define the domain terms (protocol, target, entry, line, metric, level,
recovery, guest mode) and map each one to the code's names today. This file keeps the product's intent, scope and
constraints.

## v1 scope ([ADR 0002](decisions/0002-v1-scope.md))
Must have:
- A tracker grid of targets × days with recovery shading. Users can add, edit, delete and duplicate entries: lines
  of details, each logged or planned, and a level, planned or done ([ADR 0032](decisions/0032-entry-model.md)).
- A protocol editor covering targets, levels, metrics and icons, with multiple saved protocols.
- Accounts with cloud sync that stays correct across multiple devices, with no silent data loss.
- Guest mode: the whole app works without an account. Signing up, or signing in to an existing account, keeps the
  local data by merging it into the account ([ADR 0020](decisions/0020-sync-per-record.md)).
- A public protocol library: publishing requires sign-in; anyone can browse and download.
- Basic statistics ([spec](spec/statistics.md)): a streak, plans completed, volume and highest values.
- An installable PWA that works offline.
- Three themes, each with a light and a dark mode, built on design tokens (see Theming).
- Account deletion that removes everything the account owns on the server and clears the device used, and says what it
  can't reach: other devices, and the author's name in copies others imported
  ([ADR 0024](decisions/0024-auth-better-auth.md), amended 2026-12-22).
- Password reset by email ([ADR 0024](decisions/0024-auth-better-auth.md); built in M7).

Out of scope for v1:
- Trainer (PT) connection.
- A theme editor, and themes that users create or share.
- Any payments, ads or plan gating.
- Migrating data from the 2020 database ([ADR 0013](decisions/0013-start-fresh-data.md)).

## Non-functional requirements
- **Security baseline before any public deploy:**
  - Validate input on every endpoint, and check authorization on every write.
  - Sessions expire. Login and registration are rate-limited.
  - Cross-origin requests are refused: the app and the API share one origin, so there's no CORS. Security headers
    are set ([ADR 0023](decisions/0023-express-5-zod-contract.md)).
  - Responses never include internal error details or reveal which accounts exist. The one exception is sign-up:
    without email verification, it shows that an email is taken. Rate limits soften this
    ([ADR 0024](decisions/0024-auth-better-auth.md)).
  - No regex is ever built from user input.
  - Secrets live only in environment variables or a secret manager.
- **Privacy:** collect minimal personal data (email and name). Publish a privacy policy before launch, and expect EU
  users (GDPR basics).
- **Browsers:** from 2023 or later; on an iPhone, iOS 16.4 (user, 2026-12-25). iOS 15 may follow in V2
  ([#446](https://github.com/Sebsterio/protocool/issues/446)).
- **Accessibility:** target WCAG 2.2 AA; the app must be usable by keyboard and with a screen reader.
- **Performance:** fast first load on mobile, and the app works offline after the first visit.
- **Cost:** free tiers only until usage justifies more. Every paid option needs the user's approval.
- **Developer experience:** commands work on Windows first, and local start is one command.

## Monetization readiness (constraints, not features)
The options under consideration are ads in a free tier, paid cloud sync, or both. Build neither yet, but avoid choices
that would make them expensive later:
- Check feature availability through one seam (for example `can(user, feature)`) instead of scattering checks for
  features that might become paid.
- Keep sync behind a service boundary so it can be gated or metered.
- Avoid rigid full-viewport layouts that leave no room to add a region later, such as an ad slot.
- Keep room for a plan or entitlements concept in the user model, but don't build it.

A note on ads: in the EU they require a cookie-consent flow and changes to the privacy policy. They also clash with a
minimal, theme-agnostic UI, and they pay only at real traffic. Weigh them against paid sync when the time comes.

## Theming ([ADR 0003](decisions/0003-theming-tokens-first.md))
Requirements:
- The UI stays minimal and theme-agnostic. Components use semantic design tokens (CSS custom properties) only, never
  hard-coded colours.
- v1 ships a token contract ([ADR 0036](decisions/0036-theming-tokens-and-first-paint.md)) and three themes with a light
  and a dark mode, switchable at runtime, with the choice saved on the device. A skin is a look with its own
  stylesheet: v1 has two for the tracker's grid ([ADR 0040](decisions/0040-tracker-skins.md)), and v2 brings skins for
  the whole app.
- After v1: an in-app theme editor, themes that users create, and possibly theme sharing (a candidate paid feature).

Lessons from the 2024 experiments (git history was mined once; don't repeat it):
- Six approaches were tried:
  - a JS theme provider that generated a palette from one seed colour;
  - a list of named colour schemes and gradients;
  - a colour picker, later generalised into a Picker component;
  - an animated gradient background;
  - SCSS semantic tokens layered over CSS variables;
  - a glass-style UI.
- The JS palette generation outgrew the SCSS that consumed it, and was reverted as "temporary". **Lesson:** define and
  freeze the token contract first: names, roles, and pairs such as a background with its on-background colour.
  Generators and editors should only ever write token values.
- Styles grew piecemeal and were repeatedly extracted. (Settled in M4b: colours live only in the tokens,
  [ADR 0036](decisions/0036-theming-tokens-and-first-paint.md).)

Salvage pointers (inspect at the theme milestone; reuse ideas, don't copy designs blindly):
- `archive/theme-js-2024` (commit 520de02):
  - `client/src/theme/palette.js` and `client/src/utils/color.js` (colour conversions, YIQ, luminance, hue rotation);
  - `client/src/theme/theme-context.jsx` and `client/src/static/schemes.js`;
  - the token SCSS: `client/src/style/root.scss`, `client/src/style/library/_vars.scss` and `_utils.scss`.
- `archive/glass-ui-2024` (commit b87cd1e): `client/src/style/theme/ui-glass.scss`.
- On `main` today: `client/src/components/picker/*`, a generic swatch picker.

## Lessons from the prototype
- The Redux structure was reorganised about five times. Settle the structure in M3, before migrating. (Settled in
  M3: Dexie replaces Redux, [ADR 0022](decisions/0022-state-dexie.md).)
- Sync bugs kept coming back. Each sync replaced the whole other copy (last write wins), with no conflict handling, so
  sync correctness is a v1 requirement with its own tests. (Now per record: [ADR 0020](decisions/0020-sync-per-record.md).)
- Deployment was fragile: about 10 fix commits on Heroku. Deploy a container built in CI and verify it on PR previews.
- The prototype stored program fields and log entries as JSON strings, which blocked both validation and statistics.
  (Now typed records: [ADR 0021](decisions/0021-database-mongodb.md), [ADR 0032](decisions/0032-entry-model.md).)

## Data policy
Start fresh. No user data from the 2020 database is migrated, and the old cluster is deleted or has its password
rotated in M0.

## Open questions
- The domain name, decided in M7 (needs budget approval).
- The monetization model, decided after v1 from usage data.
