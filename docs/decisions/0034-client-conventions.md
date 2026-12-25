# 0034. Client code conventions

- Date: 2026-12-12
- Status: Accepted, amended 2026-12-13: more than one function in `sync/` may clear the device (A-9).
- Builds on: [0022](0022-state-dexie.md) (Dexie behind a data layer, UI state in React)

## Context
The [2026-12-11 audit](../audits/2026-12-11/final-synthesis.md) traced the client's data-loss bugs to conventions that
were never written down. An action carried a copy of the record from an old render (A1-01, A2-01), an editor moved on
before its write had committed (A1-02), and drafts weren't tied to what they edit. Imports also cross the layers that
ADR 0022 describes: `data/` and `sync/` import each other, and the sync service uses Dexie directly (#197).

M4c (#211) fixes these. This record states the rules, so that later milestones keep to them. The user approved their
outline with the M4c plan on 2026-12-12; the details are Claude's proposal.

## Decision

### 1. Layers
In `client/src/`, a folder imports only from itself and from the folders listed here. The table covers TypeScript
imports between these folders, type imports included. It doesn't cover stylesheets, or packages other than Dexie.

| Folder | May import |
|---|---|
| `utils`, `assets` | nothing |
| `routes/paths` | nothing |
| `api` | `utils` |
| `data` | `utils` |
| `sync` | `api`, `data`, `utils` |
| `contexts` | `api`, `data`, `sync`, `utils` |
| `components` | `utils`, `assets` |
| `containers` | everything above |
| `routes` (the route table) | `containers`, `components`, `assets`, `utils` |

- `index.tsx` and `containers/app` put the app together. `index.tsx` may import anything, and `containers/app` may
  also import the route table.
- Only `data/` imports Dexie (`dexie` and `dexie-react-hooks`), and only `data/` uses its `db.ts` and `write.ts`.
  Other folders call its read hooks and its write functions.
- `data/` doesn't import `sync/`. It offers one callback, which the sync service sets. `write()` calls it after its
  transaction commits. Applying pulled records and updating the outbox don't go through `write()`, so sync can't
  trigger itself.
- Clearing the device has to pause sync first (ADR 0022's addendum). Only functions in `sync/` clear it, and each
  does both: only `sync/` may import the `data/` functions that empty the tables.
- `components/` are generic: they get everything through props.

The audit advised against a new notification layer. This is a single callback that replaces an import: without it the
two folders keep importing each other, and no import rule can hold between them.

**Enforced by** ESLint's built-in `no-restricted-imports`, per folder (M4c step 12).

### 2. Actions carry ids
- An action, a modal's payload or a write names what it acts on by stable id: a target id and an absolute date
  (`YYYY-MM-DD`), a protocol id, or a protocol id and a target id. It never carries a copy of the record, an index, or
  a day relative to today.
- Whoever acts on the record reads it at that moment, through `data/`. A change to part of a record patches the
  current one, inside one transaction.
- A target that isn't saved yet (Add target, P-17) has no id to name. Its payload is the protocol id and "new", and
  the editor creates the blank draft.
- Four things carry data, because no stored record is a stand-in for it:
  - Undo: the state it restores (which can be an empty cell, D-6) and the stamp it expects to find;
  - Duplicate: the draft for the destination's cell, built from the saved source (D-2, D-5);
  - the Entry modal: the entry, its stamp and its target as read at the click, the baseline that Save compares the
    current record with (M-24);
  - a library protocol, which can't change and may not be saved on the device.

**Enforced by** the typed modal payload (step 8), the tests of #212 and #213, and review.

### 3. The editing feature owns its draft
- Unsaved input is React state inside the editor. The modal context holds only which editor is open and on what, plus
  an initial draft where the spec asks for one (Duplicate, D-2).
- An editor is keyed by what it edits (React `key`: target id and date, or protocol id and target id), so a draft
  can't move to another record.
- A record that changes while its editor is open doesn't rewrite the draft. The save decides, against the current
  record.

**Enforced by** the tests of #214, and review.

### 4. Wait for the local commit, never for the cloud
- When the next step depends on a write (closing an editor or a confirmation dialog, starting Duplicate's pick,
  removing the Undo toast, navigating), it awaits the `data/` function first.
- While that is pending, the whole editor, dialog or toast is blocked: its inputs, its buttons, and every way to
  close it (Escape, a click outside, the toast's timer). A local commit takes milliseconds, and this way no input or
  second action can get lost.
- If the write fails, the draft or toast stays, and the user sees the failure.
- Nothing in the UI waits for sync.
- `useReport` is only for a write that nothing waits on, such as Activate in the Private list.

**Enforced by** a test with a rejected write for each such transition, and review. Step 5 covers the Entry modal, the
Undo toast, the library preview and deleting a protocol; step 7 covers the protocol and target editors and deleting a
target.

### 5. Failures
| What happened | What the code does | What the user sees |
|---|---|---|
| A write, a request or a one-off read fails, such as reading the entry of a clicked cell or loading the library (P-11) | throws an `Error` with a readable message | the alert (`showAlert(errorMessage(error))`) |
| Input isn't valid | doesn't write | the alert |
| An expected outcome that needs its own next step, such as an entry changed elsewhere (M-24) or an Undo that was overtaken (M-17) | the `data/` function returns it as a typed result | the dialog or toast the spec names |
| Sync fails | sets the sync status and retries later | the sync status on the Tracker ([T-11](../spec/tracker.md)), not an alert; an expired session does alert |
| Rendering or a live read (`useLiveQuery`) fails | throws | the error boundary, with Try again (A-4) |

- The route pages, the modals and the rest of the app each have an error boundary.
- An error is swallowed only with a comment that says why.

**Enforced by** review.

### 6. Naming
- Files are kebab-case. `x.page.tsx` is a route's page, `x.container.tsx` connects data and contexts to the
  presentational `x.tsx`, and a hook with its own file is `use-x.ts`.
- Callback props for events are `onX`. A prop or function that performs a named action may carry the action's name
  instead (`openCell`, `cancelPicking`). A handler without a better name is `handleX`.
- Write functions in `data/`: `save` creates or replaces a whole record, `update` patches part of the current one by
  id, `set` changes a setting, and `delete` and `duplicate` do what they say. `put` is for the low-level writes
  inside a `write()` transaction.
- New and changed code follows this. Nothing is renamed for its own sake.

**Enforced by** review: a file-name lint rule would need another package.

## Consequences
- `.claude/rules/client.md` summarizes these rules for whoever edits `client/src/`, and links here.
- M4c brought the existing code into line, step by step, and turned the import rules on in step 12.
- No folders move, and there is no command framework or blanket split into containers and views: the audit found no
  payoff for either. Containers may keep importing each other.

Note, 2026-12-14: Back and Forward are an exception to section 4. They close an open dialog without waiting for a pending
save (A-8 in [general.md](../spec/general.md)). The known problem this leaves is
[#272](https://github.com/Sebsterio/protocool/issues/272), for a later overhaul of Back, Save and Cancel.

Note, 2026-12-24: that exception ends with M6a2 ([#361](https://github.com/Sebsterio/protocool/issues/361)). Back and
Forward then wait for a pending save too (A-22 in [general.md](../spec/general.md)), and section 4 applies without an
exception. Until that is built, the code still has it.

Note, 2026-12-24: the Entry modal saves by itself (M-24 and M-30 in [tracker.md](../spec/tracker.md)). This changes
section 3 for it: a change from elsewhere shows in the parts of the open modal that hold no unsaved edit, and each save
patches one part of the current record, as section 2 asks. Section 4 changes for it too: these saves don't block the
modal, and only closing it, or starting pick mode, waits for them. In section 2, the modal's baseline is what each part
held when its edit began, and Duplicate carries no draft any more. The other editors keep their drafts and Save.

## Addendum: code that loads later (2026-12-25, [#423](https://github.com/Sebsterio/protocool/issues/423))
`no-restricted-imports` doesn't see `import()` or `import("...")` types, so ESLint now refuses both in `client/src`. Only
`containers/pages.ts` loads code later.
