# Protocool codebase audit · 25 December 2026

**The foundation is sound, and two bugs should be fixed first.** Typing a decimal into a number box saves a very
different number, and logging in after using the app as a guest can replace the account's main protocol on every
device. Before M7 makes the app public, a few gaps in backups, time limits and phone support also need closing.

The audit found 73 problems: 2 high, 23 medium and 48 low. It changed no code. No way was found for one account to reach
another's data, and about 540 random multi-device sync runs all ended with the same data everywhere.

## What came of it
The findings describe the code before the fixes. The fixes are in
[#423](https://github.com/Sebsterio/protocool/issues/423), and went live on the same day. What isn't fixed:
- **Only slowed down:** using up the database's weekly transfer by reading the public library (part of B2-01). Smaller
  pages and a limit per address make it take much longer, but don't rule it out. To be decided in M7 (#31).
- **Has an issue of its own:** B1-02 (#437), B1-03 (#438), B1-04 (#439), B3-06 (#440), B4-05 (#441), the rest of B6-07
  (#442), the rest of B7-08 (#443), B8-07 and the rest of B10-09 (#444).
- **Belongs to M7 (#31):** the privacy policy (B2-04), password reset (B2-05) and one version number for all
  packages (B10-10).
- **Left as it is:** B10-06 and B10-07.

Sebastian's decisions: a guest's edited starter protocol is kept beside the account's; number boxes take whole numbers
only; iOS 16.4 is the oldest supported version (iOS 15 is #446, for V2); Classic gets borders and is retired soon; only
Sebastian merges the two Google Cloud scripts. The blank page on the iPhone (#377) is gone.

## What to do first

| Order | Problem | Effort | Findings |
|---|---|---|---|
| 1 | **Decimals are saved as other numbers.** Typing 12.25 kg saves 125, and 2,5 saves 25 | S | [B5-01](B5-spec.md) |
| 2 | **A guest's starter protocol replaces the account's at log-in,** on every device and without a question. Entries of targets that only the account had show nowhere. *Needs a decision* | M | [B1-01](B1-data-and-sync.md) |
| 3 | **The page stays blank for good** when the browser gives the app no storage, or its script doesn't load. This may be the iPhone in #377 | S | [B6-01](B6-accessibility-and-browsers.md) |
| 4 | **Backups can stop without anyone noticing,** and after 30 days none are left. The alert emails didn't arrive in the test | M | [B9-01](B9-ci-releases-backup.md) |
| 5 | **Requests wait for the database without a limit.** A stalled database, which may be the cause of #356, keeps the user waiting for up to a minute, and the server may log no cause | S | [B3-01](B3-server.md) |
| 6 | **An app that stays open is signed out after 7 days,** even when used daily, because a sync renews the session but not the cookie | S | [B3-02](B3-server.md) |
| 7 | **Reading the public library isn't limited** and can use up the server's memory | M | [B2-01](B2-security-and-privacy.md) |
| 8 | **Quick fixes that visitors notice:** the header says "flX", Enter doesn't submit the log-in form, a target copied twice gets a name already taken, and on small phones the dates scroll out of sight | S each | [B4-01, B4-02](B4-client-code.md), B5-02, B6-02 |
| 9 | **A guest with years of data waits** about 2 s longer at each start on a slow phone, and each edit takes five times the work. Two small changes remove most of it | S | [B7-01, B7-02](B7-performance.md) |

## Before the app goes public (M7)
- **Accounts:** a password can't be changed, and a lost device can't be signed out (B2-02). Password guesses aren't counted
  per account (B2-03).
- **Privacy policy:** it needs answers the app doesn't have yet, such as an export of one's data (B2-04).
- **Password reset:** four settings to get right when it is built (B2-05).
- **Screen readers and contrast themes:** a recovering day is read as "empty", and with Windows' contrast themes a done
  level looks like an empty cell (B6-03, B6-04).
- **Running the service:** there is no runbook, for example for removing someone's published protocol (B10-05).

## After that
- **Loading data:** the wait for the server at a guest's start, moving years of data to or from an account, and drawing the
  grid (B7-03 to B7-06).
- **Tests:** one cause of random CI failures has a one-line fix (B8-01). Six guards against lost or misplaced data have no
  test that would notice their removal (B8-02, B8-03).
- **README:** the local production build refuses every write, and the need for a replica set isn't mentioned (B10-01,
  B10-02).
- **Restoring a backup:** four additions to the written steps (B2-06, B9-02, B9-05, B9-09).

## Decisions for Sebastian
1. **Guest data at log-in (B1-01).** Recommended: the account keeps its own starter protocol, and the guest's edited one
   is saved beside it.
2. **Decimals (B5-01).** The spec allows only whole numbers, so 22.5 kg can't be recorded. The bug can be fixed either way;
   whether to allow decimals is a separate choice.
3. **The iPhone (#377).** Is it the phone that worked later that day (#390), and does an open preview load on it now? If
   not: which iOS version, and is Lockdown Mode or "Block All Cookies" on?
4. **Oldest supported browser (B6-05).** Recommended: iOS 16.4, which is what the build targets.
5. **Contrast in the Classic skin (B6-08).** Give it stronger borders, or record that it is exempt.
6. **Scripts Claude may merge (B9-07).** Two scripts that you run with full rights to Google Cloud aren't on your list.

## What was asked about earlier
- **The new restore step** (#338, `scripts/restore-test.sh`): now rehearsed, and it works. The database, the backup and
  the restore were real; Google Cloud was replaced by a stand-in (B9).
- **The hang in #356:** the cause wasn't found. A database that stops confirming writes gives the same symptoms, and the
  new readiness check doesn't protect against that (B3).
- **Performance:** now measured (B7).
- **The audit of 11 December:** its high and medium product defects are fixed or decided, except names of copied targets
  (A1-04). B10 has the table of all 38 findings.

## Reports
| | Area | High | Medium | Low |
|---|---|---|---|---|
| [B1](B1-data-and-sync.md) | Local data and sync | 1 | 0 | 3 |
| [B2](B2-security-and-privacy.md) | Accounts, security and privacy | 0 | 4 | 5 |
| [B3](B3-server.md) | Server, API and database | 0 | 2 | 5 |
| [B4](B4-client-code.md) | Client architecture and React code | 0 | 2 | 5 |
| [B5](B5-spec.md) | Behaviour against the spec | 1 | 1 | 2 |
| [B6](B6-accessibility-and-browsers.md) | Accessibility, phones and browsers | 0 | 4 | 5 |
| [B7](B7-performance.md) | Performance, measured | 0 | 6 | 2 |
| [B8](B8-tests.md) | Test quality | 0 | 1 | 6 |
| [B9](B9-ci-releases-backup.md) | CI, releases, backup, dependencies | 0 | 1 | 8 |
| [B10](B10-docs-and-last-audit.md) | Documentation, and the last audit | 0 | 2 | 7 |

B3-05 and B10-03 repeat B2-01 and B5-02, and are counted once. **High** loses or exposes data, or blocks a main task.
**Medium** is wrong in a realistic case. **Low** is everything else worth fixing. Effort: S is hours, M is a day or so,
for a person.

## How it was done
The [plan](PLAN.md) names the model and effort for each area. The audit covers `main` at `0f023c5`.
- **Starting point:** lint, type checks, the build, 1,925 Vitest tests and 144 end-to-end tests all passed on Node 26.
- **Ten subagents** each audited one area and tried to reproduce what they found.
- **Second check** of every high and medium finding by the orchestrator. All were run again and
  confirmed, except B2-04, B3-03, B6-04 and B9-01, which were checked by reading the code. B3-01 was run again for one of
  its five cases.
- **Changed in that check:** B3-03, B8-02 and B8-03 went from medium to low.
- **Security details:** the measurements for B2-01, B2-03 and B2-08 first went to Sebastian privately, because the
  repository is public. They were added on the same day, once their fixes were live.

## Limits
- Everything ran in Chromium on Linux. No iPhone, Safari, Firefox or screen reader was used.
- The hosted app, Google Cloud and Atlas weren't touched, so nothing here says whether last night's backup ran.
- Timings come from a shared machine with a simulated slow phone. The comparisons are more reliable than the numbers.
