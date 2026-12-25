# B5 · Behaviour against the spec (general, tracker, protocols, statistics)

The app follows the spec closely: 130 of the 148 live requirement IDs are plainly fine. The one serious problem is
typing into number boxes, which silently stores a different number when the text has a decimal point or comma. The
rest is one broken corner of target duplication, two small departures from the spec and a few gaps in it.

## Findings

### B5-01 · Typing a decimal into a number box silently stores a very different number
**High · Reproduced · S**

Every key press is rounded and clamped, and the result is written back into the box while the user is still typing.
The next digit is then appended to the rounded number. Observed in Chromium, then read from IndexedDB:

| Typed | Stored |
|---|---|
| 1.25 | 15 |
| 5.25 | 55 |
| 12.25 (kg, quick bar) | 125 |
| 2,5 | 25 |
| 12,25 (de-DE, fr-FR context) | 999 |
| 2.5 / 22.5 | 3 / 23 |

It affects the Entry modal, the quick bar's new line and the metric default in the target editor (12.25 gives 125).
The value saves by itself (M-30), and it then feeds volume and highest values. `kg` and `km` are starter metrics where
fractions are normal.

- Evidence: `client/src/containers/entry-modal/components/line-inputs.tsx:44-54`,
  `client/src/containers/entry-modal/entry-modal.utils.ts:117-121` (`toNumber`),
  `client/src/containers/protocol-target-menu/protocol-target-menu.utils.ts:39-52`.
  The M-4 test (`client/test/component/entry-modal.test.jsx:177`) only types `1500`.
- Checked: typed key by key in the real app. Nothing else guards it. #374 asks only whether an iPhone keyboard offers a
  decimal point, not about this. Not checked: a real browser with a comma-decimal UI language, or a phone keyboard.
- Fix: keep the typed text while the box has the focus and convert once, on blur or store. Refuse the separator, or
  round the whole number (2,5 to 3), never digit by digit. Whether to allow decimals at all is a spec question (below).

### B5-02 · Duplicating a target twice makes two targets with one name, which then can't be saved
**Medium · Reproduced · S**

Press Duplicate on "arms" twice: the protocol has two targets named "arms (copy)". P-25 says names are unique in a
protocol. Saving any edit of either copy, such as only its description, is then refused with "Another target in this
protocol has that name." until the user renames it. With a name of 50 characters, duplicating the copy once is enough,
because the cut name equals the source's.

- Evidence: `client/src/data/protocol-targets.ts:65-72` (no uniqueness check),
  `client/src/data/protocol-edits.ts:104-109` (`refuseInvalid` on every update).
- Checked: both cases driven in the protocol editor. P-18 gives only the "<name> (copy)" form.
- Fix: number the copy when the name is taken ("arms (copy 2)"), cutting the base name to fit.

### B5-03 · The mouse wheel or a touchpad swipe changes a focused number, and it is saved
**Low · Reproduced · S**

M-31 says there are no arrows and no swiping to change a number. After a click in a number box, scrolling with the
pointer over it steps the value: one wheel tick turned 20 kg into 19, and closing the modal stored it. With the modal
scrolling, this is easy to do without seeing it.

- Evidence: `client/src/components/input/input.tsx:74-95` (a plain `type="number"`, no wheel handling); only the
  spinner arrows are hidden (`client/src/containers/entry-modal/components/number-steps.scss:21-23`).
- Checked: Chromium, Entry modal. No test sends a wheel event to a box.
- Fix: blur the box on `wheel`, or use a text input with `inputmode` (which also helps B5-01).

### B5-04 · The active list's button on the Protocols page is not disabled, unlike P-1 says
**Low · Read only · S**

P-1: "The active list's button is disabled." The button is a pressed toggle (`aria-pressed`) and stays enabled. The
change looks deliberate (the accessibility PR #402), but the spec still says disabled, and the test titled P-1 asserts
the pressed state.

- Evidence: `client/src/containers/protocols/protocols.page.tsx:46-48`,
  `client/test/component/protocols.test.jsx:37-38`.
- Fix: update P-1 (the user's file).

## IDs that aren't plainly fine

| ID | Behaviour | Test with the ID | Note |
|---|---|---|---|
| M-4 | partly | no decimal typing | B5-01 |
| P-27 | partly | no decimal typing | B5-01, metric default |
| M-31 | partly | no wheel | B5-03 |
| P-25 | contradicted via Duplicate | only the editor's Save | B5-02 |
| P-18 | as written, but clashes with P-25 | doesn't duplicate by name twice in the app | B5-02 |
| P-1 | contradicted | asserts the other behaviour | B5-04 |
| P-3 | implemented | doesn't check that the current card is highlighted | |
| T-24 | implemented (CSS) | none | real phone check is in #374 |
| T-1 | implemented | none | |
| A-27 | implemented | none; #348 tests cover it without the ID | |
| S-11 | implemented | none; S-3 to S-6 tests cover the parts | |
| G-1 to G-7 | implemented (v1 parts) | none | goals |

The other 130 live IDs: implemented as written, with a titled test.

## Gaps and contradictions within the spec
- **No decimals (M-4, P-27).** Values are whole numbers, so 22.5 kg or 5.25 km can't be recorded. The spec doesn't say
  what typing one should do, and the code guesses per key press (B5-01).
- **Copy names (P-5, P-18 against P-25).** "<name> (copy)" isn't unique the second time. Protocol names have no
  uniqueness rule, so only targets break.
- **Planned on a past day (D-4 against M-12).** D-4 says a copy keeps every state, so Duplicate or Move can put a
  planned level from a future day onto a past one, while M-12 says levels can't be planned for the past (M-6 likewise
  offers no Add plan there). The code follows D-4.
- **P-1** against the built toggle buttons (B5-04).

## Checked and sound

Read in the code, not driven in the browser, except the date helpers, which a script ran.

- Statistics maths, read against S-3 to S-10: streak across gaps and recovery days, today not ending it, first of two
  equal longest runs, 100% only when all lines are done, Monday weeks, empty and zero values, removed metrics,
  checkboxes, hidden and archived targets, entries after today.
- Local-date helpers over 1500 days in nine time zones, including ones that skip or repeat midnight: no errors.
- Press functions, Cycle level, Done all and next, Undo after quick actions, Duplicate and Move onto filled days (ask,
  replace, undo both cells, stale writes refused), copy to future days, values matched by label and type.
- Entry modal draft: parts stored separately, warnings on changes from elsewhere, Custom level rules.
- Delete, Reset, archive and hide; sources capped at 20; publish refused without a visible target or with a closed
  source, on the server too; library paging and the agreed one-minute cache.
- Device settings follow a change made in another tab.

## Not checked
- "Has a titled test that really checks it" rests on the test titles for the fine IDs; I read bodies only where I
  doubted the behaviour. No tests were run.
- Visual rules (T-6, T-7, T-16, T-17, T-23, A-14), PWA and update (A-16, A-17), sync holds (M-29) and account
  switching (A-27): code or test titles only, not driven in the browser.
- Real phones, on-screen keyboards, screen readers, and browsers other than Chromium.
