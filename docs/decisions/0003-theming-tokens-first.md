# 0003. Theming: design tokens first, editor after v1

- Date: 2026-12-02
- Status: Accepted. Timing amended by [0027](0027-styling-plain-css-tokens-after-m4.md).

## Context
The minimal UI is intentional: the app is meant to work with any theme, and users will later create their own themes
in an in-app editor. Six theming experiments in 2024 stalled. The JS that generated colour palettes grew faster than
the SCSS that used it, and that JS was reverted.

## Decision
- During the migration (M4), move every colour and other themeable value into semantic design tokens, defined as CSS
  custom properties with a fixed set of names (the token contract).
- Ship 2–3 preset themes in v1.
- The theme editor, user-made themes and theme sharing come after v1 (M8).

## Consequences
- Components may use only tokens. From M4, a stylelint rule makes hard-coded colours an error.
- The token contract gets its own ADR in M3.
- The archived work is evaluated in M8, not reused earlier. It lives in two tags: `archive/theme-js-2024` and
  `archive/glass-ui-2024` (see [PRODUCT.md](../PRODUCT.md#theming-adr-0003)).
- Theme sharing is a candidate paid feature (see [0004](0004-monetization-deferred.md)).

Note, 2026-12-03: [ADR 0027](0027-styling-plain-css-tokens-after-m4.md) moves the token contract, the colour
migration and the stylelint rule from M4 to a new milestone, M4b (UI and design tokens), right after M4. Tokens are
plain CSS custom properties. The principles above stand.

Note, 2026-12-14: [ADR 0036](0036-theming-tokens-and-first-paint.md) defines the token contract. A *theme* is now a set of
values; a look that needs its own stylesheet is a *skin* ([general.md](../spec/general.md)).
