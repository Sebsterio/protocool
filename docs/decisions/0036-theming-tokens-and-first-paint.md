# 0036. Design tokens, themes and modes, and how they reach the first paint

- Date: 2026-12-14
- Status: Accepted, amended 2026-12-14, 2026-12-22 and 2026-12-24 (see the Amendments), extended by
  [0040](0040-tracker-skins.md)
- Builds on: [0003](0003-theming-tokens-first.md) (tokens first), [0027](0027-styling-plain-css-tokens-after-m4.md)
  (plain CSS custom properties)

## Context
M4b (#85) adds three themes, a light and a dark mode and a cell size. The spec says what they do
([A-10 to A-14](../spec/general.md), [T-6](../spec/tracker.md)). 0027 left the token contract and the future of SCSS to
M4b. What shaped the choice:
- The design brief asks for the minimum, and for cheap ways to keep a theme per protocol and later skins possible.
- The server's Content-Security-Policy allows scripts only from the app's own origin, and no inline ones.
- IndexedDB can only be read asynchronously, so after the browser may already have painted.
- The audit's A2-08 ("Clear cache" erases saved preferences) no longer applies: that control was removed.

## Decision
### 1. One layer of semantic tokens, with `light-dark()`
- All tokens live in one plain CSS file, `client/src/style/tokens.css`. Components use tokens only.
- **A theme sets** the background, the accent, done and planned, each with the colour of the text on it
  (`--color-accent`, `--color-on-accent`). It is a block for `[data-theme="sky"]`.
- **Shared by all themes:** text, borders, surfaces, the empty cell, errors, shadows and the icon filter.
- **Permanent tokens,** the same everywhere: spacing, type sizes, radii and durations.
- Each colour holds both values, `light-dark(#light, #dark)`, in hex. The mode sets only `color-scheme`: `light dark`
  for System, or one of the two. System mode then needs no script, and native controls follow.
- A token computed from a theme's colour is declared in the themes' blocks, not on `:root`: a custom property's `var()`
  is resolved where it is declared, so on `:root` it would keep the default theme's colour.
- Shades that Sass computes today become written-out values, and shadows keep their transparency. Icons are `<img>` files,
  so a filter per mode adapts them. Native controls get their border, focus and `accent-color` from tokens.
- The Tracker's sticky date strip, row headers and corner get solid colours, so scrolled cells don't show through them.
- Stylelint (`client/.stylelintrc.js`) bans raw colours everywhere except `tokens.css`, with its built-in rules: hex,
  named and functional colours, also in gradients, shadows and Sass variables. It doesn't see styles in TSX, so a theme's
  swatch sets `data-theme` on itself and uses the tokens.

| Option | Effort | Risk | Keeps later features possible |
|---|---|---|---|
| **One layer, `light-dark()`** (chosen) | low | needs a browser from mid-2024 (iOS 17.5) | yes |
| One layer, a light and a dark block | medium | dark values written twice, and they drift | yes |
| Palette, semantic and component layers | high | too much for three themes; the 2024 attempts stalled like this | best for skins |

### 2. localStorage, one module, and a small script before the first paint
- Theme, mode and cell size are one JSON value in localStorage. They aren't workout data: they don't sync, and they stay
  when the device's data is cleared (A-13).
- `client/src/data/appearance.ts` is the only module that reads or writes it. It checks the stored value, falls back to
  the defaults, applies it to `<html>`, and follows changes made in another tab.
- `client/public/appearance.js`, a classic script in `<head>`, does the same before the first paint. It has to repeat the
  key, the defaults and the allowed values; a unit test runs both on the same inputs and compares the results.
- The page's background and `color-scheme` are on `<html>`, in the stylesheet that the built page loads in `<head>`, so
  they are right before React starts. The dev server loads styles later and may flash.
- The browser bar's colour (`theme-color`) follows the theme's background. The installed app's splash screen comes from
  the static manifest and doesn't.
- When the cell size changes, the tracker is redrawn with today in the middle, instead of adjusting the scroll position.
- Moving the theme to the protocol later changes this module, not the components.

| Option | Effort | Risk |
|---|---|---|
| **localStorage and a script file** (chosen) | low | one more small request |
| localStorage and an inline script | low | needs a hash in the CSP that breaks when the script changes |
| IndexedDB, like the other device data | medium | read too late, so the wrong colours flash |

### 3. SCSS stays
It stays for nesting and mixins. Themeable values move from SCSS variables to custom properties. Converting about 30 files
gives the user nothing, and native CSS nesting has no `&__element`, which most of them use.

### 4. Checks
- **In CI:** axe scans in all 6 combinations of theme and mode, and a unit test that computes the contrast of the token
  pairs. axe reports text over a gradient as "incomplete" rather than as a failure, so the unit test covers the recovery
  tails, for log and plan text at both ends. The scans include a tracker with entries, and fail on an incomplete contrast
  result that the unit test doesn't cover.
- **Locally:** Playwright compares screenshots with Windows baselines that are committed. Fonts render differently on
  each system, so these baselines would fail in CI, and Linux ones would need a CI run for every deliberate change.
  The browser's date is frozen, so the timeline looks the same every day.
- **Fonts** are the device's own. The Google Fonts links go, and the CSP entries for them.

## Consequences
- Browsers from before mid-2024 show the app without its colours. Accepted for v1.
- Screenshots protect only the slices that run them: a change made without them isn't caught by CI.
- Skins may later need a component layer on top of these tokens.

## Amendment (2026-12-14): the tokens as built
- **Section 1, text on the cells:** it doesn't come from the theme. Log and plan text use `--color-cell-log` and
  `--color-cell-plan`, shared by all themes, so there are no `--color-on-done` and `--color-on-planned`. The contrast
  unit test checks both against the cells' fills, with the recovery tails, in all 6 combinations.
- **Section 1, what a theme sets:** also `--color-accent-soft`, the tint behind a primary action and the active
  navigation item.
- `--color-on-accent` stays in the contract and the contrast test, though nothing uses it yet: the restyle puts no text on
  a solid accent fill, and the first such element needs this colour.
- **Section 1's table and the Consequences, older browsers:** the production build (Lightning CSS) replaces every
  `light-dark()` with custom properties, so browsers from before mid-2024 should get the colours too. This isn't tested
  on such a browser.

## Amendment (2026-12-22): the tracker's target column
- **Section 2, the stored value:** it also holds `targetsExpanded`, whether the tracker's target column shows the names
  ([T-4](../spec/tracker.md)). `public/appearance.js` skips it: only React draws the column, and it reads the value on
  its first render, so nothing flashes.

## Amendment (2026-12-24): the tracker's settings since M6a
- **Section 2, the cell size:** it is gone. The tracker scale and the cell height replaced it
  ([A-19, A-20](../spec/general.md)). A stored cell size is ignored, and goes with the next save. A new
  scale or skin redraws the tracker with today in the middle; a new cell height doesn't.
- **Section 2, the stored value:** it also holds the tracker's skin ([0040](0040-tracker-skins.md)), the target icons
  ([A-26](../spec/general.md)) and the presses (A-21). `public/appearance.js` sets only what is on `<html>`: the theme,
  the mode and the skin. Only React draws the rest.

## Amendment (2026-12-26): the icon style
- **Section 2, the stored value:** it also holds the icon style ([A-32](../spec/general.md)), which
  `public/appearance.js` skips. A device that saved settings before has none, so it gets the default, Silhouette.
- **How the icons load:** each Silhouette or Anatomic set, male or female, is two lazy files of SVG text: the starter
  protocol's icons (15 of them since #391, 17 to 19 kB gzipped), and the rest (about 155 kB for Silhouette, 275 kB for Anatomic). Only
  the chosen set loads. The start waits for neither file; the second loads once an icon in it is needed, or else right
  after the start (#506). As separate images, the addresses of the first 242 alone put 4.4 kB in the first load, which
  has a budget ([0031](0031-performance-no-ssr.md)), and the service worker would fetch them one after another. The
  service worker stores all four sets, so a change of body or style works offline.
