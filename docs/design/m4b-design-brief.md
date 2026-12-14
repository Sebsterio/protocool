# M4b design brief

Input for planning M4b (epic #85), from the user's decisions on 2026-12-13. It replaces the earlier brief. It is not a spec: the planning session turns it into changes to `docs/spec/`, ADR updates and the epic's plan, and asks the user the open questions at the end. Where this brief and a merged spec disagree, the spec wins.

> **Superseded in part (2026-12-14).** The planning interview answered the open questions, and the spec now holds the
> result ([A-8 to A-15](../spec/general.md), [tracker.md](../spec/tracker.md)). Main differences: "preset" became
> *theme*; there are no background gradients in M4b, only a plain background colour per theme and mode; and the Entry
> modal's level row gets a new layout. Section 4 (style direction) and section 5 (don't block) still apply.

## 1. Goal

M4b does the minimum needed for the UI to meet modern standards and look decent. The design system grows incrementally as later features need it; refactoring or rewriting it later is acceptable. Don't build for themes or features that aren't in this brief.

## 2. In scope

1. **Token contract:** plain CSS custom properties ([ADR 0027](../decisions/0027-styling-plain-css-tokens-after-m4.md)), with semantic names, roles, and pairs such as a background with its on-background colour. Sort styles into *permanent* (layout, the spacing and type scales) and *variable* (mode, preset values, cell size).
2. **Light and dark mode:** follows the device by default; the user can force light or dark. Saved on the device. Control: explicit System / Light / Dark choice.
3. **Colour presets:** 2–3 fixed presets. Each preset sets a **background gradient, an accent colour, a done colour and a planned colour**, and **every property has two values: one for light and one for dark**. The preset is chosen in settings and saved on the device. Every preset × mode combination passes the axe contrast checks. No free colour picker. The background gradient shows behind the whole app (behind the Tracker grid too)
4. **Cell size:** a variable, with a control in settings next to the presets, saved on the device. The spec names the range (minimum, default, maximum). Control: slider.
5. **General UI restyle,** following section 4: buttons, inputs, selects, modals, settings, spacing, and possibly fonts. **One unpolished pass, then stop.** Changes are CSS, or small markup changes in files already being touched, with no new components or behaviour.
6. **Raw colours:** a stylelint rule against raw colours outside the tokens; move the existing hard-coded colours into tokens; fix the quoted CSS variables.
7. **Accessibility:** the contrast failures found by M4's axe scans, the accessibility decided on #200 (#220), and keyboard operability (#221). The audit's final synthesis recommends doing the behaviour and keyboard work before applying tokens.
8. **Whether SCSS stays** (left open by ADR 0027).

## 3. Out of scope

- **The Tracker grid's look.** The raised cells and the grid's layout stay as they are. Only two things change there: its colours move to tokens (including the done and planned colours from the presets), and its cell size becomes the variable from 2.4.
- **Skins** (looks that need their own stylesheet), the **Minimal** look as a whole, and the later themes.
- **A theme per protocol** (a separate feature, coming soon) and syncing the preset with the account.
- **Customization** beyond choosing a preset.
- **Controls shown in the reference that the app doesn't have** (month title, week stepper, text labels in the navigation, a "Log entry" button).
- **The desktop layout** (M6).

## 4. Style direction (not a spec)

The reference crops in `docs/design/references/` (`minimal-light-controls.png`, `minimal-dark-controls.png`) show the feel to take. They are inspiration only. That means:

- a light, airy look with generous spacing;
- one sans-serif family, with large headings in a light weight;
- the primary action as a soft tinted pill in the accent colour; secondary controls as thin-outlined rounded fields;
- the active navigation item as a tinted pill; quiet icons elsewhere;
- thin dividers instead of boxes;
- in dark mode, near-black surfaces with the same accent.

The crops don't show inputs, forms, modals or settings; apply the same direction there.

## 5. Don't block what comes next (cheap rules, not features)

- **A theme per protocol is coming soon.** Keep reading and writing the chosen preset behind one small module, so that moving it from the device to the protocol is a small change.
- **Skins may come later.** Keep class names stable and keep the look out of the markup, so that a later stylesheet can restyle components.
- **The row-header column will be resizable** later, so that names can show beside icons.
- **Mobile-first.** Currently it's mobile-only. Desktop layout will be added in M6.
- **Statistics charts (M6)** will take their colours from tokens.

## 6. Notes for the planning session

- **Vocabulary, proposed by the user:** *skin* for a look that needs its own stylesheet, *theme* for a set of values within a skin. M4b has one skin (the current one) and 2–3 themes, which this brief calls presets. Settle the terms and record them in `docs/spec/general.md`; ADR 0003, PRODUCT.md and the roadmap say "themes" for the whole thing.
- **T-6** (`docs/spec/tracker.md`) leaves the planned colour's details to M4b. The presets now supply done and planned colours; the spec has to say how they combine with a level's intensity.
- **First paint:** the preset and the mode are on the device, so read them before React renders and the wrong colours never flash. If they go in localStorage, resolve audit A2-08 ("Clear cache" clears the whole origin's storage).
- **The roadmap's done condition** for M4b is to be restated for this scope: no raw colours outside the tokens; the presets, the mode and the cell size switch at runtime and survive a reload; the axe contrast checks pass for every preset × mode.
- **Verification:** Playwright screenshots of the main screens and the settings, at a mobile viewport, for each preset × mode, and at the minimum and maximum cell sizes.

## 7. Open questions (for the planning interview)

2. How many presets (2 or 3), what are they called, and which is the default?
3. Self-hosted or system fonts?
4. SCSS: keep it or move to plain CSS?
