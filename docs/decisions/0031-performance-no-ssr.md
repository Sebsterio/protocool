# 0031. Performance: no SSR, and the tuning pass just before v1

- Date: 2026-12-05
- Status: Accepted, amended 2026-12-25 (see the amendments)

## Context
The user wants common web optimisations, such as code splitting and SSR, on the roadmap. The state on 2026-12-05:
- The production build is one 570 KB JS chunk (over Vite's 500 KB warning). `client/src/routes/routes.tsx` imports
  every page eagerly.
- `server/app.ts` serves `client/dist` with `express.static` defaults: hashed assets aren't cached as `immutable`,
  and `index.html` isn't marked `no-cache`.
- The UI, fonts and images are temporary. M6 still adds statistics, the public library and the PWA
  ([0026](0026-pwa-vite-plugin-pwa.md)).
- PRODUCT.md asks for a fast first load on mobile and offline use after the first visit.

## Decision
- **No server-side rendering.** The app is local-first: data lives in IndexedDB on the device
  ([0022](0022-state-dexie.md)), every page is per-user, and the service worker serves the app shell. SSR would render
  a shell without data, add a render path to every request on Cloud Run (which slows cold starts on the free tier), and
  conflict with the precached offline shell. Private pages have no SEO need. If M7 adds a landing page, build-time
  prerendering of the public pages (landing, privacy policy) is the option to consider.
- **Most tuning waits for a performance pass, M6b, between M6 and M7.** Measuring now would measure a UI that will
  be replaced and routes that M6 will change, so thresholds and chunk layouts would be redone.
- **Two things come earlier:**
  - Cache headers go in M5, because they're about deploys working correctly: without them, a browser that cached
    `index.html` before a deploy asks for chunks that no longer exist. A warn-only bundle-size report also goes in M5,
    so size growth is visible on each PR.
  - Route-level code splitting goes with the PWA in M6, because lazy chunks must be tested with the offline precache
    and the update prompt.

## Consequences
- ROADMAP gains the M5 items, the M6 changes and the M6b outline. Lighthouse CI moves from M6 to M6b.
- M6b's measurements come from the PR preview URL, so they depend on M5's previews.
- React Compiler and list virtualisation are adopted only if profiling shows a need.

## Amendment (2026-12-25): Lighthouse in CI
- **`@lhci/cli`** (approved by the user, 2026-12-25) runs in CI's `lighthouse` job, a need of `ci-pass`: the five pages of
  the header, as a guest on an emulated phone, three times each on the pull request's preview.
- **It fails** when a page's median run has a performance score under 90, accessibility under 100, best practices under 90,
  a largest contentful paint over 2.5 seconds or a layout shift over 0.1 (`lighthouserc.cjs`).
- **The cost:** a preview that can't deploy now blocks a merge. Rerun its deploy, then the `lighthouse` job. The reports are
  kept with the run for a week, and go to no other service.

## Amendment (2026-12-25): M6b's loading changes
- **Library files.** React with the router, Better Auth, Dexie, TanStack Query and Zod are files of their own
  (`client/vite.config.js`). They change less often than the app, so after a release a browser downloads about 50 kB of
  JavaScript for the start instead of about 204 kB. The first visit pays for it with 4 kB more (208 kB; all gzipped), because
  smaller files compress less well.
- **Brotli:** the installed `compression` uses it already for browsers that take it. A test makes sure.
- **`GET /api/library`** (since #481 also `/summaries` and `/:id`, which the app uses instead) may be kept for a minute (`max-age=60`), so the public list can be that much out of date (user,
  2026-12-25). After that, the `ETag` that Express makes saves sending an unchanged list again. A tab that has published
  something asks the server each time, until it is loaded again, so that the user finds their protocol there.
- **The bundle-size check fails the build** above 218 kB of initial JavaScript, gzipped: about 4% more than the 208.8 kB
  measured with these changes and the Tracker changes of #390, and 1 kB more since #438 (`scripts/bundle-size.mjs`).
