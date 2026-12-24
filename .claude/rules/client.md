---
paths:
  - "client/src/**"
---

# Client code

Follow [ADR 0034](../../docs/decisions/0034-client-conventions.md); read it before changing how features are put
together. In short:
- **Layers:** section 1's table says which folder may import which. Most often missed: `components/` import only `utils`
  and `assets`; only `data/` touches Dexie; `data/` never imports `sync/`; containers import `routes/paths`, not the
  route table.
- **Ids, not copies:** actions and modal payloads carry a target id and an absolute date, or a protocol id. Read the
  current record when acting, and patch it inside one transaction.
- **Drafts:** live in the editor, which is keyed by what it edits.
- **Local commit first:** await the `data/` write before closing, navigating or advancing; on failure keep the draft.
  The editor is blocked meanwhile. `useReport` is only for writes that nothing waits on. Never wait for sync.
- **Bound to an account (#222):** a server request for the signed-in user goes through `forAccount` (`contexts/auth.tsx`),
  and an action on local data that awaits something first captures its device or generation before that.
- **Failures:** throw a readable `Error` for the alert; return a typed result when the spec gives the outcome its own
  dialog or toast.
- **A new page** goes into `preloadPages` (`containers/pages.ts`). Otherwise a tab on an old version can't open it once a
  new version is in place (A-17). Only `utils/service-worker.ts` and `client/vite.config.js` know the service worker.
- **A new table or synced record type:** follow the lists in [ADR 0039](../../docs/decisions/0039-archived-targets.md) and
  the note on old tabs in `data/db.ts`. An upgrade keeps the data.
