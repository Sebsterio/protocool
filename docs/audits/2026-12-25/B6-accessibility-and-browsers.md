# B6 · Accessibility, phones and browser support

Names, roles, focus and announcements in the Tracker are in good order, and the earlier checks hold up. What they could
not see is worse: on a phone the dates scroll off the grid, in forced colours a done level disappears, and a screen
reader calls a recovering day "empty". For #377 there are two ways to get exactly the reported page, permanently white
and with no message: a browser without IndexedDB, and one that refuses site storage. Whether either was the cause on
that iPhone can't be known from here. Everything below was run in Chromium; no Safari, iPhone or screen reader was used.

## Findings

### B6-01 · When the browser has no storage for the app, the page stays blank for good, with no message
**Medium · Reproduced (in Chromium) · S**

Nothing is drawn until the local database has answered, and nothing outside React says so when it doesn't. Four cases
end with an empty `#root` on the near-white background, and no text:

| Case | Why | Checked by |
|---|---|---|
| **No `indexedDB`**, as in iOS Lockdown Mode | Dexie's `liveQuery` returns without a value or an error when `indexedDB` is missing (`dexie.mjs:6312`), so `watchDevice` (`client/src/data/device.ts:78`) never calls back, and `DeviceBoundary` renders `null` (`client/src/contexts/device.tsx:47`) | property removed before load; the console stays silent too |
| **Site data blocked** (Chrome's setting; expected for Safari's "Block All Cookies") | `removeLegacyStorage()` reads `localStorage` in its default argument (`client/src/data/local-data.ts:69`) without a `try`, in an effect above every error boundary (`client/src/containers/app/app.container.tsx:22`), so React removes the whole app | Chromium's real setting "block cookies and site data" |
| **The database doesn't open**, because a suspended tab holds an older version | the same `null`, with no time limit. The app appears once the other tab is closed. The next schema version could cause this | a second tab that ignores `versionchange` |
| **The script fails to load or parse** | `client/index.html:19-20` has only an empty `#root` and a `<noscript>` | entry file answered with 404, and with a syntax error |

A-4 promises "a message with Try again instead of a blank page" for an unexpected error. WebKit disables IndexedDB in
Lockdown Mode: its commit "Disable IndexedDB in Lockdown Mode" is from 2022-12-13, and the flag is in the settings
file of its current branches. A database that reports an error on opening is handled: the message shows. One that
throws at once shows the alert over an endless spinner.

**Fix:** catch the `localStorage` error; test for `indexedDB` before `watchDevice` and give up waiting after a few
seconds, both with a message; put a short text in `#root` that the stylesheet reveals after about 5 seconds and React
replaces ("Protocool can't start. It needs a browser from 2023 or later that may store data").

### B6-02 · On phones the dates scroll out of sight with the grid
**Medium · Reproduced · S**

The date row is sticky, but its column is only as high as the visible part of the grid, not as its rows. Once the grid
is scrolled further than that, the dates go with it, and nothing says which day a column is. With the default settings
and the starter's eight targets:

| Screen | Scrolled to the end | Last row selected |
|---|---|---|
| 375 x 553 (a small iPhone with Safari's bars) | dates gone | dates gone |
| 390 x 664 | visible | gone |
| 412 x 785 | visible | visible |
| 667 x 375 and 844 x 390 (sideways) | gone | gone, from the second row on half cut |

More targets make it worse everywhere, and #391 adds some. T-16 says that the selected pill "stays below the dates".
Evidence: `client/src/containers/tracker/components/tracker-table/tracker-table.scss:15` (`align-items: stretch` in a
box of fixed height, with up to 10rem of padding) and `components/column/column.scss:10` (`position: sticky`). At
375 x 553 with a cell selected the column is 271 px high and its rows 720 px.
**Fix:** `height: max-content` on `.tracker-table__content`. Tried in the running page at 375 x 553, unselected: the
dates stay. Add an end-to-end test that scrolls to the last row on a small screen.

### B6-03 · In forced colours a done level looks like an empty cell
**Medium · Reproduced · S**

With Windows' contrast themes (`forced-colors: active`) the browser drops fills and shadows. In both skins:
- A done level without lines, and every recovery tail, vanish. The cell looks empty. A planned level keeps its dashed
  border, so the plan shows and the done work doesn't.
- The selected pill has no outline: it is a blank patch over the row lines. Its outline is a shadow.
- Today's date loses its circle (only the bold weekday is left in Vivid, nothing in Classic).
- In Statistics, the pressed one of Daily / Weekly looks like the other. In Settings, the theme swatches are blank.

The header, the level buttons and the streak calendar have rules for this mode; the grid has none
(`client/src/containers/tracker/vivid.scss:136,146,312`, `components/pill/pill.scss:41,54,93`,
`client/src/containers/statistics/statistics.scss:186`, `client/src/containers/settings/settings.scss:23`).
**Fix:** in `@media (forced-colors: active)`, a solid border for done, a line for tails, an `outline` for the selected
pill, a border for today and for a pressed choice. No test uses this mode; one screenshot per skin would do.

### B6-04 · A screen reader hears "empty" for a recovering day, and never which day is today
**Medium · Reproduced (accessibility tree) · S**

After a done level with two days of recovery, the next two cells are named "arms, Sat Dec 26 2026, empty". The
recovery, which is what the tail is for, is only in the drawing. Nor does anything mark today: no name says it and
nothing has `aria-current`, while sighted users get a filled circle. The streak calendar in Statistics does say
"recovering" and "today", so the two pages disagree. WCAG 1.1.1 and 1.3.1. T-10 asks only for what the cell holds, so
the spec has the gap too. Evidence: `client/src/containers/tracker/components/pill/pill.utils.ts:23-36` (no recovery),
`components/day/day.tsx:55` (`isToday` reaches only a class name).
**Fix:** add "recovering" (or "planned recovery") and "today" to the cell's name, and to T-10. Keep them out of the
quick bar's announcement, or it gets long.

### B6-05 · Below iOS 16 accounts silently don't work, below iOS 15 the page is blank, and no minimum is stated
**Low · Reproduced by removing the API; versions from MDN's compatibility data · S**

Vite's default target is Safari 16.4, but it converts syntax only, not missing functions. The built files need:

| iOS | What happens |
|---|---|
| 16.4 and later | everything the build uses at the start is there |
| 16.0 to 16.3 | should work; the layout rules for wide screens don't apply (`@media (width >= …)`) |
| 15.0 to 15.8 | opens. `AbortSignal.timeout` is missing (`client/src/api/auth.ts:140`, `client/src/sync/sync-service.ts:286`): sign-up works, then nothing syncs, and after a reload the user is signed out, with no message. Before 15.4 the Tracker shows "Something went wrong" (`Object.hasOwn`) |
| 14 and earlier | blank page: private methods in the first files are a syntax error |

There is no lookbehind, `v` flag, top-level await, `Promise.withResolvers` or `toSorted` that would break earlier; the
newer functions found are all tested for before use.
**Fix:** decide a minimum (16.4 fits the build), write it in the README and PRODUCT.md, and let B6-01's text say it.

### B6-06 · Undo, the pick mode and a change of page are likely not announced
**Low · Reproduced in the page; the effect on a real screen reader is not verified · S**

- The Undo toast and "Pick a day to copy to" are status regions that enter the page with their text already in them
  (`client/src/containers/modal/components/undo-toast.tsx:102`,
  `client/src/containers/tracker/components/duplicate/duplicate.tsx:33`). Screen readers reliably speak changes inside a
  region that was there before. `app-update.tsx:11` knows this and keeps its region in the page. After Duplicate, the
  only thing sure to be heard is the source cell's name, so the mode seems not to have started.
- Opening a page from the navigation changes the title, but nothing is announced and the focus stays on the link. A-28
  says that a screen reader says the title; that holds only for a full load.

This adds to #416: who doesn't hear of Undo can't reach it in time.
**Fix:** keep the two regions in the page and fill them; announce the page's title from one region after a navigation.
Put both on the list for the test with VoiceOver and TalkBack (#374).

### B6-07 · On a phone held sideways, header, title and quick bar leave no room for the selected cell
**Low · Reproduced · M**

At 667 x 375 the space between the date row and the quick bar is 143 px, and the selected pill is 120 px high, but its
lower 15 px are under the bar (20 px at 844 x 390). T-16 says it is clear of the bar. The grid reserves 4.5rem for the
sync button below the bar as well (`tracker-table.scss:20`), more than is left. At 320 x 256, which is 400% zoom on a
laptop (WCAG 1.4.10), 75 px of grid remain and only the pill's top edge shows.
**Fix:** on low screens (`max-height: 30rem`) hide the month title or put it in the corner, use a one-line quick bar,
and reserve no extra room for the sync button while the bar is open.

### B6-08 · In the Classic skin, done and planned are told from empty by faint colour
**Low · Computed from the tokens · S to decide, M to change**

A done level's fill against an empty cell has a contrast of 1.3 to 2.1, a planned one's 1.2 to 2.1 (`tokens.css:43-44,
57-58,71-72,102`). A-14 asks for 3:1 for the parts needed to recognize a control. The relief helps at intensity 3 and
hardly at 0 or 1. Done and planned *tails* differ in colour alone, at 1.03 to 1.27 to each other, and T-7 says so on
purpose, which conflicts with WCAG 1.4.1. The contrast test doesn't compare fills with the empty cell, so it passes.
Vivid is better: its fills reach 3.6 to 4.8. Its done tail (1.8 to 2.0) is the weak part.
**Fix:** a thin border in a strong colour for done, a dashed line for planned tails as in Vivid, and the pairs in the
test. Or record in the spec that Classic is exempt because Vivid is the default.

### B6-09 · With a browser font size of 200%, the Entry modal can't be used on a phone
**Low · Reproduced · S**

At 390 x 664 with the default font at 32 px, the modal's title and its Move and Duplicate buttons fill the card. Notes
and Done lie below the screen and nothing scrolls to them. At 175% the form is a strip of 134 px; at 150% it works.
"Today" is cut off from 175%, and at 1280 px the last link of the header is. The Tracker's own text doesn't grow, by
design (A-19). Page zoom avoids all this, so WCAG 1.4.4 is arguable. Evidence:
`client/src/containers/modal/modal.scss:21`, and the card scrolls only for confirmations.
**Fix:** let the card scroll when the form has less than about 12rem, and let the title row wrap.

## The blank page on an iPhone (#377)

**What the records show**
- The preview of #373 was removed when that pull request was merged: its log says the address, its versions and its
  database were deleted at 19:20:47 to 19:20:57 UTC on 2026-12-24. The issue was written at 20:40 UTC. It doesn't say
  when the page was opened. After 19:21 there was no app at that address.
- The address was also redeployed at about 18:54 and 19:10 UTC, during the test.
- #390, written at 23:33 UTC the same day, says "Confirmed on both phones": on the iPhone, the note stays above the
  keyboard and the sync button sits right. The note came with #373. So the app has run on **an** iPhone. Whether it
  was the same phone and the same browser isn't recorded.

I built #373's commit: it needs the same iOS versions as `main`, and goes blank in the same cases.

| Cause | Verdict |
|---|---|
| The content security policy, or an inline script | **Excluded.** No inline scripts, no `upgrade-insecure-requests`, all files from the same origin |
| Syntax or a function too new for iOS 16 or later | **Excluded**, as far as the compatibility data goes |
| No service worker, `navigator.locks`, `BroadcastChannel`, `visualViewport`, `inert`, `crypto.randomUUID`; the server slow, down or answering 500 | **Excluded** as a cause of a blank start: each was simulated, and the start page shows |
| Private browsing | **Unlikely:** Safari gives it temporary storage |
| Lockdown Mode, or "Block All Cookies" | **Possible, and the best match** for "completely white": permanent, no message (B6-01). Both are rare settings |
| iOS 14 or earlier | **Possible** (B6-05), but not if it is the phone of #390 |
| Opened while the preview was replaced or after it was removed | **Possible, and the best match with the times.** An old page whose files are gone is blank; a removed address should show Google's "not found" text, which isn't blank |
| A fault that only Safari has | **Can't be excluded** without running Safari, but unlikely after #390 |

No cause is likely enough to call it the cause.

**Ask Sebastian two things:** (1) Is it the iPhone that worked later that day, and does the app open on it now, in
Safari, at a preview that is still open? If yes, close #377 as the removed preview, and fix B6-01 anyway. (2) If not:
which iOS version, and is Lockdown Mode or "Block All Cookies" on? With B6-01 fixed, the page itself would say it.

**What CI can catch**
- End-to-end tests in today's Chromium that start the app without `indexedDB`, with a `localStorage` that throws, and
  with a missing entry file, and expect a text. These cover every blank page reproduced here.
- Playwright's WebKit running the smoke test: finds faults of Safari's engine, but only in its newest version, and it
  has neither Lockdown Mode nor old iOS.
- A check of `client/dist` against the stated minimum version, for syntax and functions. Only this finds B6-05's kind.

## Checked and sound
- Accessibility tree of the Tracker, quick bar, level view, pick mode and Entry modal: every control has a name and a
  role; the grid's rows own their cells in the right order; `aria-selected`, `aria-pressed`, `aria-expanded` and the
  switch are right; the dialog is modal and takes the focus.
- Selecting a cell and setting a level are announced, once each.
- Inputs, selects and the note are 16 px, so iOS doesn't zoom in on them. `-webkit-` prefixes for text selection,
  masks and the blur are in the build, and `text-size-adjust` is set.
- 320 px wide: no page scrolls sideways. The Entry modal works at 320 x 256.
- A press that turns into a scroll, or is cancelled, does nothing (read). There is no drag that needs an alternative.
- The quick bar's place above the keyboard uses the visual viewport and ignores pinch zoom (read; confirmed in #390).
- Reduced motion: the quick bar, the level slide and the sync icon respect it. Small transitions of 0.2 s on hover and
  on the switch don't, which is harmless.
- Forced colours: header, streak calendar, chart bars, slider and level buttons work.

## Not checked
- Any real Safari, iPhone, Android phone or screen reader. Playwright's WebKit couldn't be downloaded here.
- That iOS's "Block All Cookies" makes `localStorage` throw: expected from WebKit's behaviour, tested only in Chromium.
- The home indicator and notch in the installed app (the page doesn't use safe-area insets), and VoiceOver's support for
  `aria-owns` in the grid. Both belong on #374's phone list.
- Text spacing (checked in #402 and #410), and forced colours in the protocol editor.
