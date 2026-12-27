# Functional spec

What the app does, from the user's point of view, split by area. The user is the source of intent. For agents, this
spec is the source of truth: when code, tests or other docs disagree with it, the spec wins, and where it is silent,
make a provisional choice, flagged on the task issue and in the PR (see CLAUDE.md).

| Area | File | IDs |
|---|---|---|
| Purpose, concepts, scope, app-wide behaviour | [general.md](general.md) | G, A |
| Tracker | [tracker.md](tracker.md) | T, M, D, Q |
| Protocols | [protocols.md](protocols.md) | P |
| Statistics | [statistics.md](statistics.md) | S |

Sign-in and accounts are out of scope, except what happens to the device's data (A-6, A-9, A-27), two actions of the
Account page (A-29), where logging in leads (A-30), confirming the email address (A-37), a forgotten password (A-38),
the privacy policy (A-39) and confirmation messages (A-41). The spec applies equally to a signed-in user and to a guest, who
uses the app without an account ("Continue as guest").

Conventions:
- Every requirement has a stable ID, such as `M-6`, and tests cite it in their titles (`it("M-6: …")`). A retired
  requirement keeps its number, marked *(retired)*. IDs are never reused.
- Marks: *(derived)* follows from a decision, but the user hasn't stated it. *(today)* is current behaviour that the
  user hasn't confirmed. *(open)* is undecided. *(later)* is after v1.
- The user drafted this spec, and Claude rewrote it after interviews on 2026-12-05.
