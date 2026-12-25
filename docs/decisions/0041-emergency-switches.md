# 0041. Emergency switches for publishing and sign-ups

- Date: 2026-12-25
- Status: Accepted (the user asked for the switches; their design is Claude's and provisional)
- Builds on: [0038](0038-account-limits.md) (limits), [0010](0010-cicd-previews-no-staging.md) (releases)

## Context
The limits of 0038 are numbers in the repo, so a change needs a PR, CI and a release. That is too slow while someone
floods the library or makes accounts by the hundred ([#479](https://github.com/Sebsterio/protocool/issues/479)).

## Decision
- **One document in our own database** (`switches`, `_id: "current"`) with two fields, `publishing` and `signUp`. The owner
  edits it in Atlas ([RUNBOOK](../RUNBOOK.md)). The server makes it when it isn't there. Code: `server/switches.ts`.
- **Only `true` is on,** so a mistake in a value turns the feature off. Without the document or a field, it is on.
- **Off is a 503** `unavailable` with a message of ours, which the app shows. It raises no alert. Everything else goes on.
- **The server remembers the values for 30 seconds,** and keeps the last ones when it can't read them within 2.5 seconds.
- **For on and off only.** The numbers stay in `server/limits.ts`.

Not chosen: environment variables (a change in Google's console starts a new version of the service, and the next release
resets it to what `release.yml` lists), and an admin page (it needs an admin role and a stronger sign-in).

## Consequences
- Whoever can write to the database can use the switches. That is the owner, and the app itself, which only creates the document.
- Restoring a backup brings back the switches of that time (the header of `scripts/restore-test.sh` says so).
- The server reads one small document at most every 30 seconds, and only when someone publishes or signs up.
