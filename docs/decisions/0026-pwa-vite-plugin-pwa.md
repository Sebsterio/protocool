# 0026. PWA: vite-plugin-pwa for the app shell

- Date: 2026-12-03
- Status: Accepted, amended 2026-12-24 (see Amendment)

## Context
PRODUCT.md asks for an installable PWA that works offline after the first visit. Today:
- CRA's `serviceWorker.js` is never registered.
- The manifest has no icons and no scope.

Offline *data* lives in IndexedDB ([0022](0022-state-dexie.md)), so the service worker only caches the app shell and
static assets. Installed apps also escape Safari's 7-day eviction of site storage, which the research brief cites;
that's a reason to make installing easy.

Facts checked on 2026-12-03:
- **vite-plugin-pwa 2.0.0** (2026-10-03) supports Vite 3–8. Its only breaking change is a Node 20.19 floor.
  - Its maintainers have frozen the package to critical fixes. New work goes into successor packages and a Workbox
    fork, on a timeline the issue doesn't make clear ([vite-pwa#933](https://github.com/vite-pwa/vite-plugin-pwa/issues/933)).
  - Workbox 7.4.1 is still its latest release.
  - Reports say workbox-build pulls in packages with build-time audit advisories.
- **Serwist 9.6** (2026-11-25) is an actively maintained Workbox fork. It means writing our own small service worker.
- **A hand-written service worker** would need about 80 lines, and we'd manage the precache list ourselves.

## Decision
- **vite-plugin-pwa 2** with `generateSW`:
  - It precaches the built assets.
  - Navigations fall back to `index.html`, except under `/api`.
  - API calls aren't cached; data goes through Dexie and sync.
- **Updates use `registerType: "prompt"`.** A "new version available" prompt reloads only when the user accepts, so
  an edit in progress is never lost.
- **A full manifest:** name, short name, `start_url` and `scope` of `/`, `display: standalone`, theme and background
  colours, and 192 px, 512 px and maskable icons. The icons come from M4b's UI work, which lands before the PWA is
  built in M6.
- **Isolation.** The plugin's config and one registration module are the only files that know about it, so a move to
  its successor or to Serwist stays small.
- **Dev:** the service worker is off in dev, so it never caches dev builds.

## Consequences
- **Built in M6** ("an offline, installable PWA", ROADMAP). M4 only deletes CRA's `serviceWorker.js`.
- **An offline e2e test:** load the app, go offline in Playwright, reload, and check that the shell and the local data
  appear.
- **Follow vite-pwa#933,** and plan the swap when the successor packages ship.
- The build-time audit advisories are dev-only. Each dependency digest notes them.

## Amendment (2026-12-24): installing doesn't protect a guest's data on iOS
The Context gives Safari's eviction as a reason to make installing easy. On an iPhone or iPad the installed app has its own
storage, so a guest who installs it starts without their data. So the app suggests an account to guests instead
([A-18](../spec/general.md)). *(From general knowledge of iOS, not tested; check it on a device when this is built.)*
