# 0040. Two skins for the tracker's grid

- Date: 2026-12-24
- Status: Accepted, amended 2026-12-25 and 2026-12-27 (see the amendments)
- Builds on: [0036](0036-theming-tokens-and-first-paint.md) (design tokens, themes and modes)

## Context
The design update (M6a3, #362) gives the tracker a new look. The user wants to keep the current one next to it for now,
for the tracker's grid only, and skins for the whole app in v2 (#376). The other redesigned parts, the Entry modal and
the protocols pages, replace what they had. The spec: [A-24](../spec/general.md), [T-6, T-7 and
T-23](../spec/tracker.md).

## Decision
- **A device setting, `trackerSkin`:** `classic` or `vivid` (the default since #390, first `classic`), stored with the
  others in `data/appearance.ts`. It is on `<html>` as `data-tracker-skin`, next to the theme and the mode, and
  `public/appearance.js` sets it too.
- **The same components draw both skins.** The markup already says what a cell holds (`data-level`, `data-intensity`,
  `data-tail`), so a skin is mostly CSS. The differences in TypeScript are the column's size, which comes from
  `tracker.sizes.ts`, the month title and the Today button over the grid, and one more marker on a pill that has lines
  and no level: whether any of its lines isn't done, also a hidden one.
- **One file for Vivid,** `client/src/containers/tracker/vivid.scss`, with every rule under
  `[data-tracker-skin="vivid"]`. Classic's rules stay in the components' own files, and know nothing of Vivid. To drop
  Vivid, delete that file and its setting; to drop Classic, move Vivid's rules into the components' files.
- **Colours are tokens in `tokens.css`,** as for everything else. Each theme sets Vivid's done and planned colours and
  the colour of the text on them, so the contrast test checks them with the rest.
- **Checks:** the contrast unit test covers both skins in all 6 combinations of theme and mode: the text, and the
  planned pill's dashed border against its fill (3:1). axe scans every core page in Vivid, the default, and the tracker
  with entries in Classic too, because nothing else changes with the skin.

| Option | Cost | Why not |
|---|---|---|
| **An attribute and one stylesheet** (chosen) | about one more file, and one more set of contrast and axe checks | |
| Replace the current look | least | the user wants to compare the two in use |
| A second set of components | each change to a cell is made twice | the two would drift |
| Skins for the whole app now | every page twice | in v2 (#376) |

## Consequences
- A change to a cell's markup or states has to be looked at in both skins.
- The screenshot baselines, local on Windows, show the default skin: Vivid, since #390. Classic has none.
- Two skins are a cost to end, not to keep: choosing one before the v1 release is proposed on #362.

## Amendment (2026-12-25): Classic is on its way out
The user will retire Classic soon. Until then it shows that the design system supports more than one skin, while other
changes go on and before a new skin comes.
- No test is only about how Classic looks. The end-to-end tests and the accessibility scans use Vivid. What stays: the
  setting and the switch between the skins, the unit tests of the sizes, and the contrast of the tokens. Some tests of
  behaviour still use Classic for its narrower columns or lower rows.
- Classic's done pills get a thin border, ~~and its planned tails a dashed line,~~ because the fills alone were too close to an
  empty cell's (A-14).
- 2026-12-26: the user removed the dashed line of Classic's planned tails. Their colour alone tells them from done ones,
  which misses A-14. That is accepted, because the skin goes.

## Amendment (2026-12-27): Classic is deprecated
The user keeps Classic in v1, but without spending anything on it. This replaces what the amendment above keeps for it.
- **No test, contrast check, screenshot or review is about Classic.** The tests that used it for its narrower columns or
  lower rows use Vivid. What stays is the test that the setting switches between the skins.
- **A change to the tracker is made for Vivid.** Classic may look worse after it, and nobody has to check that.
- To drop it later: see "One file for Vivid" above.
