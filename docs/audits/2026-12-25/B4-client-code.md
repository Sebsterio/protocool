# B4 · Client architecture and React code

The architecture holds up: a mechanical import check finds no break of ADR 0034's layers, type escapes are rare and
explained, and no floating promise, missing cleanup or stale-closure bug turned up. What is wrong is mostly on the
surface that a visitor meets first: the desktop header still shows the prototype's name, Enter doesn't submit the login
forms, and the Account page offers two forms that do nothing. None of the findings loses data, and none is among the
open issues listed for this audit.

## Findings

### B4-01 · Every desktop page shows the logo "flX", not the app's name
**Medium · Reproduced · S**

From 700 px width the header shows "flX" at the top left of every page. The app is named Protocool (ADR 0037), and the
rename missed this text. M4b noted it as provisional until its restyle slice (issue #85), which didn't change it, and
no open issue tracks it.

- Evidence: `client/src/components/header/header.tsx:17`; shown from `$screen-s` (`header.scss`, `&__logo`).
- Checked: built app at 1280 px; the element is visible and reads "flX" (screenshot taken).
- Fix: show "Protocool" or a real mark, and remove the two orphan comments below it (`header.tsx:26`, `:28`).

### B4-02 · Pressing Enter in the Log in or Create account form does nothing
**Medium · Reproduced · S**

The auth forms have no `<form>` element: the inputs sit in a `Fieldset` and the submit button only has `onClick`. Enter
in any field, and the "Go" key of a phone keyboard, send nothing and give no feedback. Password managers that watch for
a form submit are also likely to miss the login (not tested). The app's only `<form>` elements are in the quick bar and
its note box.

- Evidence: `client/src/containers/account/components/auth-form/auth-form.tsx:90-97`, `:154-158`.
- Checked: built app, filled Log in and Create account, pressed Enter in Password: no `/api/auth/sign-*` request, and
  `form` count 0. No spec line asks for or forbids it.
- Fix: wrap each mode's fields in `<form onSubmit>` with `preventDefault`, and make the submit button `type="submit"`
  (and the others `type="button"`).

### B4-03 · "Manage account" and "Connect with PT" open forms whose buttons silently do nothing
**Low · Reproduced · S**

A signed-in user can fill in an old password, new name, email and new password, press Done, and nothing happens: no
request, no alert, no change. Connect with PT does the same with a PT's email and the user's password. Both say
"Feature currently unavailable" above the fields, so the user is warned, but on a showcase this is the first thing a
reviewer of the Account page would criticise: two dead forms that collect passwords, and a typo ("authrize").
PRODUCT.md records the PT stub as out of v1 scope, and ADR 0002 says it "can stay unused, or be removed". The Manage
account stub is in neither.

- Evidence: `auth-form.container.tsx:34-35` (`update={() => {}}`, `connect={() => {}}`), `auth-form.tsx:113-139`,
  `client/src/containers/account/account.page.tsx:95-96` (the two buttons).
- Checked: built app, filled and submitted both: page text unchanged, no alert, no account request.
- Fix: remove both buttons, both modes and the no-op props until the features exist.

### B4-04 · Log out has no pending state, so a second press starts a second log out
**Low · Reproduced · S**

Log out first syncs, then ends the session, then clears the device; each request can take up to its timeout. Meanwhile
the button looks and behaves as before. Pressing it again runs the whole flow twice in parallel. Here the end state was
correct, but with unsent changes offline the user can also be asked twice (read, not run). The auth forms and the two
delete-data questions block themselves with `useCommit`.

- Evidence: `client/src/containers/account/account.container.tsx:53-60` (no `commit`), `account.page.tsx:94`.
- Checked: built app with API answers delayed 4 s: 2 s after the press the button was enabled; a second press gave two
  `POST /api/sync` and two `POST /api/auth/sign-out`.
- Fix: run it through the container's `commit` and pass `isPending` to the button (with `busy`, to keep focus).

### B4-05 · The three "delete this data" questions are native `window.confirm` calls inside the auth context
**Low · Read only · M**

Before another account's data is cleared, and before unsent changes are lost at log out, `contexts/auth.tsx` calls
`window.confirm`. Everywhere else the app uses `AskDialog`, which focuses Cancel first. A native confirm is unthemed,
says OK and Cancel although the text asks "Delete the data and log in?", and in common browsers focuses OK, so a stray
Enter accepts the deletion (browser behaviour, not tested here). The layer table explains it: a context can't import a
dialog. This is also where the client's largest file shows its cost: 653 lines holding the session lookup and retry,
every account action, about 20 message strings and these prompts.

- Evidence: `client/src/contexts/auth.tsx:127-150` (the prompts), `:79`, `:162`, `:532` (their callers);
  `client/src/containers/modal/components/ask-dialog.tsx` (Cancel focused).
- Checked: read; no spec or ADR line asks for the native dialog.
- Fix: have `signIn`/`signOut` take a `confirm` callback or return a typed "needs confirmation" result (ADR 0034,
  section 5), and ask with `AskDialog` in the account container. The messages can move to their own file.

### B4-06 · The layer lint rule doesn't see `import()` or `import("…")` types
**Low · Reproduced · S**

ADR 0034 names `no-restricted-imports` as what enforces the layers, and says type imports are covered. That rule checks
`import` and `export … from` statements only. A file in `components/` with `await import("@/data/db")`,
`await import("dexie")` and `type T = import("@/data/db").Database` lints clean. No such import exists today: the five
dynamic imports are all in `containers/pages.ts`.

- Evidence: `eslint.config.js:150-160`.
- Checked: added that probe file in a copy and ran ESLint: no error. A static re-export of a forbidden module in a
  second probe file was reported, so the config was active.
- Fix: add `no-restricted-syntax` selectors for `ImportExpression` and `TSImportType` in the layer blocks (allowing
  `containers/pages.ts`), or say in the ADR that review covers them.

### B4-07 · Dead and leftover code that a reader notices quickly, including a mixin that can't compile
**Low · Reproduced · S**

- `client/src/style/library/_utils.scss:1` is `$foo: bar; // TEMP`, and the file is forwarded by the library index.
- `_mixins.scss:73-85`: `max-width` writes `calc($screen-s -1px)` for `s`, `m`, `l` and `xl`. Sass refuses it
  (`"+" and "-" must be surrounded by whitespace`). It goes unnoticed because nothing includes `max-width`.
- Unused styles: `@keyframes slide` (`global/_animations.scss:7`), `.no-layout` (`global/_util.scss:3`), `$sizing-m`,
  `$sizing-2xl`, `$timing-bounce` and the `m`/`l`/`xl` breakpoints (`library/_vars.scss`).
- Props no caller passes, with their CSS: `Menu size` (so `menu--h-m`), `Row wrap`, `Text center` and `right`.
- `RequireAccount` is used only by its test; no route needs it (`routes.tsx:27-29` says so). Every nav route has
  `inNavBar: true`. `getDateInfo` returns a `dateStr` nobody reads. `assets/icons/nav/tracker-1.svg` is unreferenced.
- Commented-out code and stale notes: `row.tsx:21-29`, `protocol-target-menu.tsx:88`, `tracker-table.tsx:14`.
- Three import cycles through barrel files (`tracker/components`, `protocols/components`, `entry-modal/components`),
  such as `day.tsx:9` importing `../index`, which exports `side`, which imports `day`. They work today.

Checked: the TypeScript checker for unused exports and unpassed props, compiled SCSS for unused classes, variables and
keyframes, the Sass compile of `max-width("s")`, and grep for each name. Fix: delete them; import siblings directly.

## Checked and sound
- Layers: 229 files and 691 imports checked by script against ADR 0034's table: no violation. Dexie only in `data/`,
  `db`/`write` only used there, the clearing functions only in `sync/`. No `indexedDB` or `localStorage` outside
  `data/`.
- Types: no `any`, `@ts-ignore` or `@ts-expect-error`; casts are confined to `api/call.ts` and `data/`, with reasons;
  two non-null assertions.
- Colours: none hard-coded in TS/TSX; stylelint bans them in styles outside `tokens.css`. Every `var()` is defined in
  CSS or set from code, and every token is used.
- Promises: every `void`ed or unawaited promise either can't reject or handles it (`commit`, `report`, `catch`);
  swallowed errors say why.
- Error boundaries: header, update bar, routes, each modal and `App` have one, as ADR 0034 section 5 asks. What runs
  above `App` at the start has none, see [B6-01](B6-accessibility-and-browsers.md).
- Effects: listeners, timers and subscriptions have cleanups; late async results are guarded (`current`, `cancelled`,
  `decisions`, `isGone`). Editors are keyed by what they edit.
- Rerenders: context values are memoised, and the memoised tracker grid keeps stable callbacks across toast and modal
  changes (read, not measured).
- React Compiler lint rules (not enabled here) report 8 ref-in-render hits. The quick bar's are false positives;
  `tracker.page.tsx:113-115` caches the last loaded entries in a ref during render, which I found harmless.
- Size: `use-entry-draft.ts` (380 lines, about a dozen refs) is the hardest hook to follow, but its rules live in the
  pure `entry-draft.ts` and I found no defect in it, so it isn't a finding.
- Duplication: the one copied rule I found is the note's "changed elsewhere" comparison (`note-box.container.tsx:57`,
  also in `data/entries.ts:188`); both behave the same.

## Not checked
- Real phones, Firefox and WebKit; screen readers, performance, sync and data integrity (other agents).
- Rerender counts weren't profiled.
- Dialog history and focus code was read, not stress-tested; statistics arithmetic wasn't verified.
- Several small presentational files (level, line and number inputs, chart, icon picker, target sections) were covered
  by the scripts only, not read line by line.
