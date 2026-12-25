---
paths:
  - "**/package.json"
---

# Dependencies

The one source for the dependency rule ([ADR 0011](../../docs/decisions/0011-agent-autonomy.md), amended 2026-12-11).

- A new dependency, or a bump of an existing one, needs the user's approval before it is installed, unless an approved
  plan (a milestone plan or an issue the user approved) names it. A minimal bump that clears a confirmed blocker is
  pre-approved: note it in the PR description with its error.
- A Dependabot PR may be opened and tested without asking. Merging it needs the user's approval, like any bump.
- One lockfile, at the root, for every workspace. Never add a workspace lockfile, and never hand-merge
  `package-lock.json`: on a conflict, take either side and regenerate it with `npm install`.
- `npm install -w <workspace> <pkg>@<old version>` nests the package in the workspace's `node_modules` and breaks
  hoisting: packages hoisted to the root can't find it. Bump to a version that hoists, or ask.
