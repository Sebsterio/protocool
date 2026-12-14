# 0027. Styling: plain CSS custom properties, with the token work after M4

- Date: 2026-12-03
- Status: Accepted. Amends the timing of [0003](0003-theming-tokens-first.md).

## Context
[ADR 0003](0003-theming-tokens-first.md) set tokens first:
- Components use semantic design tokens only.
- The token contract gets an ADR in M3, the colours move into tokens during M4, and a stylelint rule bans
  hard-coded colours from M4.

Today the client uses SCSS variables. It has three CSS custom properties, two of which hold quoted strings and so are
invalid. About 19 lines hard-code colours (PRODUCT.md).

Options presented on 2026-12-03:
- a TypeScript token contract that generates CSS, with a contrast test;
- the DTCG format (first stable version 2025.10,
  [W3C community group](https://www.w3.org/community/design-tokens/2025/10/28/design-tokens-specification-reaches-first-stable-version/))
  with Style Dictionary 5;
- plain CSS.

The user chose plain CSS, and moved the UI planning and migration until after M4: the UI becomes a concern once the
stack migration is done.

Does M4 force any of this sooner? No.
- Colours live in colocated `.scss` files. M4 rewrites the component scripts and the stack around them, so moving
  colours later touches different files, and no work is done twice.
- The one overlap: M4's axe scans ([0019](0019-test-stack.md)) may report colour-contrast failures. Those are known
  bugs, handled like any other.

## Decision
- **Design tokens will be plain CSS custom properties** in hand-written CSS: no generator, no TypeScript contract,
  and no Style Dictionary.
- **The token work moves to a new milestone, M4b (UI and design tokens), right after M4.** M4b plans and does all of
  this:
  - the contract itself: names, roles, and pairs such as a background with its on-background colour;
  - the 2–3 preset themes and switching between them;
  - the stylelint rule against raw colours;
  - moving the existing colours into tokens.
- **M4 changes styles only where the stack forces it:** Sass resolution under Vite
  ([0017](0017-vite.md)), and stylelint upgraded to run with the new lint setup
  ([0016](0016-typescript-workspaces-shared-schemas.md)). SCSS stays for now, and M4b decides whether to keep it.

## Consequences
- **ADR 0003's timing moves to M4b:** the colour migration and the start of the stylelint rule. Its principles stand,
  and it gets a dated note pointing here.
- Contrast failures that the axe scans find in M4 get expected-fail tests and issues, and M4b fixes them.
- The quoted CSS variables stay until M4b, unless they break the Vite build.
- PRODUCT.md's v1 scope is unchanged: 2–3 preset themes are still in v1.

Note, 2026-12-14: [ADR 0036](0036-theming-tokens-and-first-paint.md) settles what this left to M4b: the token contract,
and SCSS, which stays.
