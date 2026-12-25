# 0019. Test stack

- Date: 2026-12-03
- Status: Accepted

## Context
M2 set up the characterization tests ([plan](../ROADMAP-ARCHIVE.md#m2-characterization-tests)):
- Vitest 5 runs the API tests against an in-memory MongoDB, and also the client unit tests. Choosing Vitest for the
  client tests (#45) pre-empted this ADR, because fixing Jest under CRA would have meant porting every test again.
- Playwright (Chromium) runs 5 end-to-end flows against the production build.
- Selectors live only in page objects, so the client rewrite changes only the page objects.

[ADR 0008](0008-evolve-in-place-typescript.md) asks for black-box tests that survive the migration. PRODUCT.md targets
WCAG 2.2 AA, and #66 is an open accessibility bug.

Versions checked on 2026-12-03:
- Testing Library: `@testing-library/react` 16.3 (React 18 and 19), `user-event` 14.6, `jest-dom` 8.0 (Vitest 5).
- `jsdom` 31.
- `@axe-core/playwright` 4.14 (MPL-2.0, used only as a dev dependency).
- MSW 3.0 (needs Vite 6+ and TypeScript 5.9+).
- Vitest's browser mode (`@vitest/browser` 5.1) was considered for component tests, and rejected for now as slower
  and less common than jsdom.

STATUS had an open question: test-writer's "Test what the code does today" fits characterization, but not the bug
fixes in M4 or the features in M6.

## Decision
- **Vitest 5**, with three projects:
  - `api`: API tests through supertest, run on the in-memory engine of the database chosen in the database ADR;
  - `unit`: pure logic, such as utilities, the data layer and the sync logic (Redux's reducers go,
    [0022](0022-state-dexie.md));
  - `component` (new): React components in jsdom, with Testing Library, user-event and jest-dom.
- **Playwright** end-to-end tests, plus `@axe-core/playwright` scans of each core page against the WCAG 2.2 AA rules.
- **MSW 3** mocks the network in component and sync tests, in place of hand-mocked axios.
- **Type check:** `tsc --noEmit` across every workspace is a CI job under `ci-pass`.
- **Two test modes:**
  - *Characterization:* pin today's behaviour. A known bug gets an expected-fail test that links its issue (the M2
    rule).
  - *Test-first:* for a fix or a feature, write the failing test from the issue or the ADR, then change the code. For
    a known bug, the fix flips its existing expected-fail test.

  The test-writer agent follows both modes.
- Lighthouse CI arrives with the performance budgets in M6. Note, 2026-12-05: [ADR 0031](0031-performance-no-ssr.md)
  moves it to M6b, the performance pass.
- Note, 2026-12-25: tests on phones (`test/phone`), for what no desktop browser has, such as the on-screen keyboard. XCUITest
  drives Safari on an iPhone simulator, and Playwright drives Chrome on an Android emulator. No new package. They are slow,
  so they run on demand and before a release, outside `ci-pass`.

## Consequences
- M4 adds devDependencies: `@testing-library/react`, `@testing-library/dom`, `@testing-library/user-event`,
  `jsdom`, `@axe-core/playwright` and `msw`. `@testing-library/jest-dom` gets a version bump. The M4 issues name them.
- Accessibility failures that the axe scans find on today's pages get expected-fail tests and issues, like any other
  known bug.
- If the database ADR leaves MongoDB, the API test harness changes in one place: the helper that builds the app and
  its database.
