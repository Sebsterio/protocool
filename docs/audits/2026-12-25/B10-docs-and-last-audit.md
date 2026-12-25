# B10 · Prior audit follow-up and documentation against reality

The 2026-12-11 audit was acted on well: of its 38 findings, all the high and medium product defects are fixed or
decided, and what is left open is small (one reachable spec violation, three contract gaps, some test gaps). The
documentation is mostly accurate and has no broken links in living files, but a first visitor who follows the README
with a local setup hits two dead ends. STATUS and ROADMAP lag behind the overnight M6b merges.

## Prior audit (docs/audits/2026-12-11)

| ID | Gist | State | Evidence |
|---|---|---|---|
| A1-01 | Protocol edits overwrite or revive | Fixed | `client/src/data/protocol-edits.ts:1-4`, #213 |
| A1-02 | UI advances before commit | Fixed | `protocol-preview.container.tsx:35-45`, ADR 0034, #212 |
| A1-03 | Metric type change drops values | Fixed | `protocol-target-menu.utils.ts:98`, #180/#200 |
| A1-04 | Repeated Duplicate collides names | **Open** | B10-03 |
| A1-05 | Global modal owns Tracker flows | Fixed | `contexts/modal.tsx:1-4` typed, pick mode moved, #214 |
| A1-06 | Writes depend on sync singleton | Fixed | `data/write.ts:167` (`setAfterWrite`), #197 |
| A2-01 | Occupied cell opens as empty | Fixed | `contexts/modal.tsx` `openCell` reads first, #212 |
| A2-02 | No keyboard access to cells | Fixed | `pill.tsx:98`, `test/e2e/keyboard.spec.js`, #221 |
| A2-03 | Cross-target copy drops values | Fixed | D-2 (`docs/spec/tracker.md:333`), #216 |
| A2-04 | Draft outlives its target | Fixed | `modal.tsx:27,78` keyed, `protocol-edits.ts` throws, #214 |
| A2-05 | Draft/Undo overwrite newer | Fixed | M-24 (`docs/spec/tracker.md:298`), #219 |
| A2-06 | Stale "today" | Fixed | `tracker.page.tsx:107` (`useToday`) |
| A2-07 | Metadata falsely dirty | Fixed | `protocol-menu.tsx` edited fields only, #213 |
| A2-08 | Clear cache erases theme | Fixed | Options page and the control are gone (M4b) |
| A3-01 | Push masks a stale cursor | Fixed | `server/sync/sync.ts:78`, `test/api/sync.test.js:1072`, #225 |
| A3-02 | Pulled change accepts extras | **Open** | B10-06 |
| A3-03 | Tombstone keys too loose | **Open** | B10-07 |
| A3-04 | Wrong media type gives 400 | **Partly** (auth only) | B10-08 |
| A3-05 | Casts in sync persistence | Fixed enough | shared `recordFields`, one commented cast in `pull` |
| A4-01 | Request under another session | Fixed | `server/route.ts:80`, #222 |
| A4-02 | Old drafts reach next owner | Fixed | `data/write.ts:182-188`, #222 |
| A4-03 | Offline start strands outbox | Fixed | `contexts/auth.tsx` `follow()`, #225 |
| A4-04 | Write outlives deletion | Fixed | `server/owner.ts:38-51`, #223 |
| A4-05 | Cascades see one replica | Decided | P-35, #219; empty set: `docs/spec/general.md:100` |
| A4-06 | Clock correction diverges | Fixed | `server/sync/sync.ts:169`, `data/sync-store.ts:159`, #135 |
| A5-01 | Publish/logout under wrong account | Fixed | `server/route.ts:80`, `server/auth.ts` before hook, #222 |
| A5-02 | Unbounded replay metadata | Fixed | `server/sync/replay.ts:19`, #223 |
| A5-03 | Deletion leaves local copies | Decided and fixed | ADR 0024 amendment (#224), Clear this device (#223) |
| A5-04 | Author name survives in copies | Decided | ADR 0024 amendment, #224 |
| A5-05 | Logs keep too much | Fixed | `server/logger.ts:26`; Better Auth prunes expired rate rows |
| A6-01 | Tests require More to stay | Fixed | `client/test/component/protocols.test.jsx:185` |
| A6-02 | Duplicate skips pending reads | Fixed | `open-cell.test.jsx:73-97`, #212 |
| A6-03 | Axe and keyboard coverage | **Partly** | B10-09 |
| A6-04 | Day rollover only after reload | Fixed | `test/e2e/keyboard.spec.js:136` |
| A6-05 | No real session change in tests | Fixed | `test/e2e/account-switch.spec.js` |
| A6-06 | Missing operation orderings | Fixed | `test/api/auth-delete.test.js:403`, `sync.test.js:1072` |
| A6-07 | E2E depends on file order | **Open** | B10-09 |
| A6-08 | P-32 ID implies too much | Fixed | `protocol-menu.test.jsx:149,209` |

## Findings

### B10-01 · The README's local production build refuses every sign-up and write
**Medium · Reproduced · S**

`README.md:74-77` says to build, set only `NODE_ENV=production`, and open http://localhost:5000. `.env` still has the
development `APP_URL=http://localhost:3000` (`README.md:26`), and the server accepts unsafe methods from that origin
only. Script: `createApp` with that `appOrigin`, then POST with `Origin: http://localhost:5000` to `/api/sync` and
`/api/library` gives 403 "Cross-origin request refused" (Better Auth trusts the same single origin). So on the
documented page nobody can sign up, log in, sync or publish. Fix: say to set `APP_URL=http://localhost:5000` for this
run (and for the Docker image run locally).

### B10-02 · Setup docs don't say that MongoDB must be a replica set
**Medium · Reproduced · S**

`README.md:12` asks for "A MongoDB database" and `.env.example:2` says "Atlas or local". The app uses transactions.
Against a standalone `mongod` (mongodb-memory-server, 8.0.38) sign-up answers 500 "Something went wrong". Only the
Testing section mentions replica sets, for tests. Fix: say "a replica set (Atlas, or a single-node local one)" in both.

### B10-03 · Duplicating a target twice makes two with one name (A1-04)
**Counted as [B5-02](B5-spec.md) · Reproduced · S**

Open since the last audit, which asked for a collision rule. I found no decision in the spec, the ADRs, #180 or #200.

### B10-04 · STATUS and ROADMAP don't show that M6b has been built
**Low · Read only · S**

`docs/STATUS.md:5` names only M6a, and `docs/ROADMAP.md:62-66` says M6a comes before M6b, which "measures the final
UI". Epic #153 (M6b) records an approved overnight run: PRs 401, 403, 404, 408, 409, 411 merged, #413 and #417 open,
while #390, #374 and #377 keep M6a open. A new session that follows CLAUDE.md is sent to M6a only. Also, #153's done
condition needs #356 closed, and #356 stays open with an unknown cause (the user's call). Fix: one line in STATUS.

### B10-05 · There is no runbook for operating the service
**Low · Read only · M**

What exists: releases and rollback (`README.md`, `release.yml`), backups and alerts (`README.md`), first set-up and
secret replacement (header of `scripts/setup-gcp.sh`), restore (header of `scripts/restore-test.sh`). Missing:
- taking down an abusive or personal published protocol: publishing is public and v1 has no unpublish (P-31, P-36),
  so only a manual database delete works, and nothing says which collection or how;
- what to do when an alert arrives (where the logs are, decide between rollback and fix);
- rotating `BETTER_AUTH_SECRET` and the Atlas password after a leak, and what it does to users;
- handling a user's request (deletion without the password, data export), which the M7 privacy policy will need;
- outages: `setup-gcp.sh` creates no uptime check, so a service that is down without logging errors is unnoticed;
- the Google trial end (#331, known).
Fix: a short `docs/RUNBOOK.md` that links the script headers.

### B10-06 · The pulled-change schema still accepts any extra field (A3-02)
**Low · Reproduced · S**

`shared/src/sync.ts:307`: `PulledChange.safeParse` accepts a tombstone with `data` and an unrelated key.
The server builds its answers explicitly (`server/sync/sync.ts` `pull`), so only the contract check is weaker.
Fix: make the `rev` operand strict, or add `rev` to each variant; keep optional fields in mind for old clients.

### B10-07 · Entry tombstones still accept keys that no live entry can have (A3-03)
**Low · Reproduced · S**

`shared/src/sync.ts:271`: `Change.safeParse` accepts an entry tombstone with id `9999-99-99:x`. Only the sender's own
account is affected. Fix: derive the key from `LocalDate` and `TargetId`; consider already stored tombstones first.

### B10-08 · Contract routes answer a wrong media type with "missing fields" instead of 415 (A3-04)
**Low · Reproduced · S**

Signed in, `POST /api/sync` with `Content-Type: text/plain` answers 400 `Invalid fields: changes, cursor`.
The 415 check exists only for the auth paths (`server/app.ts:157`). ADR 0024 asks for the 415 on the auth
paths only, so this would extend that rule to ours.

### B10-09 · Two test gaps from the last audit remain (A6-03, A6-07)
**Low · Read only · S**

`test/e2e/publish-browse.spec.js:8-11` still needs an empty shared library and that no earlier file publishes, so a new
publishing spec can fail it without an app defect. `test/e2e/z-a11y.spec.js:106-118` scans Edit Target on its first tab
(Description) only; Icon, Metrics and Levels are not axe-scanned. Fix when next touching these files.

### B10-10 · A few documentation facts are stale or incomplete
**Low · Read only · S**

- `docs/ROADMAP.md:114` relies on "the M5 error tracker". M5 delivered log alerts; the client reports no errors.
- `docs/ROADMAP.md:116-117` plans Dependabot version updates after M4; there is no `.github/dependabot.yml`.
- `README.md` "Project docs" doesn't link `docs/spec/`, the source of intent.
- Root, server and shared `package.json` say `1.0.0` although v1.0.0 is M7's tag; the client says `0.1.0`.
- `.claude` and AGENTS layout: AGENTS "Repo layout" omits `client/src/routes/`, `assets/`, `scripts/`, `backup/`.

## Checked and sound
- Relative links and anchors in all Markdown files (script): none broken.
- Backticked paths and symbols in AGENTS, CLAUDE, rules, agents, README, spec glossary, ADR 0034 (script): only
  placeholders. Missing paths in older ADRs and PRODUCT.md are history or `archive/*` branch pointers.
- "Workout Optimizer" survives only in frozen audits, `docs/workflow-audit/` and ADR 0037, as ADR 0037 says.
- AGENTS.md plus CLAUDE.md: 119 lines, within "under 120" with no room left.
- ADR index and file statuses agree; supersession links (0028, 0030, 0032, 0033) are consistent.
- README env table matches the variables the server reads; LICENSE is MIT, matching `package.json` and GitHub.
- README having no demo link, screenshots or privacy policy is known and planned for M7.
- #418 is closed and fixed by #415; PR 419 was closed unmerged on purpose.

## Not checked
- README commands on Windows, `docker build`, `setup-gcp.sh`, the restore steps and the alerts against real Google
  Cloud; the live deployment; GitHub rulesets and settings.
- "Fixed" rows rest on reading current code, its tests' names and the closing issues; the suites were not rerun.
- The B10-01 and B10-02 scripts call the API directly, not through a browser.
