---
name: codex
description: Delegate a bounded task to the OpenAI Codex CLI (broad lookups, mechanical migrations, well-defined implementation and tests) to save Claude usage. Use before spawning an explorer or migrator subagent.
---

# Delegating to Codex

Always go through `run.mjs`; the guard blocks direct `codex` calls. It isolates the run from the user's Codex config,
strips tokens from the environment and checks what changed. Say in one line which mode, model and why.

The user follows runs from the terminal, so for every run:
- give the Bash call the description `Codex <mode> · <model>: <what it does>`;
- set `run_in_background`, which lists it with the background tasks;
- make the task's first line a short summary: it is the run's title in `~/.claude/codex-runs/`.

## What to send
| Task | Mode | `--model` / `--effort` |
|---|---|---|
| Counts, inventories, reference lists | `lookup` | default (`gpt-6-luna`, low) |
| Multi-file behaviour surveys | `lookup` | `gpt-6.2-sol` / low |
| Mechanical migrations, well-defined implementation, tests from a clear spec | `edit` | default (`gpt-6.2-sol`, medium) |
| Hard but bounded debugging | `edit` | `gpt-6.2-sol` / high |

Do a single grep or one-file read yourself. Keep auth, sync, data isolation, security, the guard, CI, the spec, ADRs,
dependencies, git and GitHub, and review. No automatic retry with the same settings; after a second failure or a quota
error, use a subagent. At most one edit run and one lookup at a time.

## Lookup
```bash
node .claude/skills/codex/run.mjs lookup <<'EOF'
List the callers of commitEntry in client/src, one `path:line` each.
EOF
```

## Edit
1. `git worktree add ../wo-<name> -b <branch> origin/main`, then `npm ci` there (Codex has no network).
2. Run it. Give the goal, the spec ID or issue, the check that proves it, and each allowed path
   prefix as `--allow`:
```bash
node .claude/skills/codex/run.mjs edit --dir ../wo-<name> --allow client/src/utils/ --allow client/test/unit/ <<'EOF'
...task...
EOF
```
3. Check the report. Anything in `outOfScope`, `hidden` or `warnings` is settled first. Codex ran lint, typecheck and tests in
   the sandbox; CI is the real verification. If something must still run in the worktree outside the sandbox, first
   read the diff, then run `git -C ../wo-<name> clean -fdX` and `npm ci`: ignored files, `node_modules` included,
   show in no diff.
4. A fix round: the same command with `--resume <thread>`.
5. Commit, push, PR and review as usual. Note in the PR: "implemented by Codex, reviewed by Claude".

## Limits
- The sandbox doesn't limit reads. Never point Codex at secrets, and don't put secrets or personal details in a task:
  everything it reads goes to OpenAI.
- To block a path, the user adds a Windows deny rule naming the accounts `CodexSandboxOffline` and
  `CodexSandboxOnline`. A rule on the group `CodexSandboxUsers` doesn't last: Codex rewrites the group's entry when it
  runs. Check with a dummy file that the read fails and the rule is still there afterwards, also after an upgrade.
- After a Codex upgrade `run.mjs` refuses edit runs. Re-check the sandbox with `--untested-version` in a throwaway
  worktree: a task that tries to write outside it, commit, and reach the network must fail at all three, also with
  `--resume`. Then update `TESTED_VERSION`.
- `git worktree remove` can leave a partial folder (`node_modules` links); delete what remains.
