# Roadmap

Every milestone has a verifiable done condition and a suggested execution mode. Open milestones are outlines, to be
detailed in their epic when each one starts; the epic tracks progress. When a milestone closes, its section here
becomes one line under "Closed milestones", linking the epic, and [STATUS.md](STATUS.md) points to the next one.

**Dependencies:** the rule is in [.claude/rules/dependencies.md](../.claude/rules/dependencies.md).

## Execution modes
Start simple: use a single session unless a mode below clearly fits better. On Max 5x, run at most 2–3 parallel tracks,
and use Opus only for judgment.

| Mode | Fits when | Token cost | Watch |
|---|---|---|---|
| Single session | Sequential work, outward-facing steps, debugging | Baseline | Context growth: start a fresh session per milestone |
| Subagents | Broad reading or research that only needs a summary | Each starts cold; cheap on haiku/sonnet | Pick the model every time; cap summary length. A usage limit can stop a background agent mid-task; resume it with SendMessage, and its work is kept (M3). Research briefs built from search snippets need a check against primary sources before an ADR relies on them (M3) |
| Worktrees | 2–3 independent tracks in parallel on this machine | About one session per track | `npm ci` per worktree, port clashes (set `PORT`), merge conflicts. `git worktree remove --force` can leave files behind on Windows, and a safety check stops Claude deleting a folder directly under `C:/`, so the user deletes it (M3). Since 2026-12-04 worktrees go only in the project's parent folder, never under `C:/` |
| Cloud session | Long, self-contained tasks that need no local secrets | About one session; runs off your machine | No access to the local `.env` or DB; needs a setup step; results arrive as a pushed branch or PR |
| `/loop` | Polling, or iterating until checks are green | One turn per tick | Set an end condition and stop when it's met. Pays off only over several fix-and-push rounds; to just wait for CI, a background `gh pr checks --watch` is enough (M2) |
| `/batch` | One mechanical change across many files | Highest: many parallel agents | Use only once tests exist; review the PRs in small groups; check that your Claude Code version has it |
| Scheduled cloud task | Recurring jobs, such as a weekly dependency digest | Per run | Keep the output small; it never merges anything |

## Closed milestones
Each one's detail is in its closed epic. M0 to M4a also have their plans in the frozen
[ROADMAP-ARCHIVE.md](ROADMAP-ARCHIVE.md) and their history in the frozen [LOG.md](LOG.md).
- **M0: Safety net and guardrails**, closed 2026-12-03 ([plan](ROADMAP-ARCHIVE.md#m0-safety-net-and-guardrails)).
- **M1: Install, build and run locally**, closed 2026-12-03
  ([plan](ROADMAP-ARCHIVE.md#m1-install-build-and-run-locally-no-optional-upgrades)).
- **M2: Characterization tests**, closed 2026-12-03 ([plan](ROADMAP-ARCHIVE.md#m2-characterization-tests)).
- **M3: Stack decisions, made together**, closed 2026-12-03
  ([plan](ROADMAP-ARCHIVE.md#m3-stack-decisions-made-together)). ADRs 0016–0027.
- **M4: Migration**, closed 2026-12-04 ([plan](ROADMAP-ARCHIVE.md#m4-migration-outline)). Epic #28, merged as
  #139.
- **M4a: Spec alignment**, closed 2026-12-10 ([plan](ROADMAP-ARCHIVE.md#m4a-spec-alignment)). Epic #165, merged as
  #182.
- **M4c: Architecture and code quality**, closed 2026-12-13, before M4b. Epic #211 has its plan, decisions and PRs.
  The conventions are [ADR 0034](decisions/0034-client-conventions.md).
- **M4b: UI and design tokens**, closed 2026-12-14. Epic
  [#85](https://github.com/Sebsterio/protocool/issues/85) has its plan, decisions and PRs. The architecture is
  [ADR 0036](decisions/0036-theming-tokens-and-first-paint.md).
- **M5: CI/CD and hosting**, closed 2026-12-24. Epic [#29](https://github.com/Sebsterio/protocool/issues/29) has its
  plan, decisions and PRs. The hosting is [ADR 0009](decisions/0009-hosting-cloud-run.md), releases and previews are
  [ADR 0010](decisions/0010-cicd-previews-no-staging.md).
- **M6: v1 features**, closed 2026-12-24. Epic [#30](https://github.com/Sebsterio/protocool/issues/30) has its plan and
  PRs.
- **M6b: Performance pass**, closed 2026-12-25, before M6a. Epic
  [#153](https://github.com/Sebsterio/protocool/issues/153) has its plan and PRs. CI enforces the budgets for Lighthouse and
  the bundle size ([ADR 0031](decisions/0031-performance-no-ssr.md)).

## M6a: UX, design and accessibility (outline)
Epic: #322. Split into sub-epics, worked on in order (user, 2026-12-24).
- **M6a1: Tracker overhaul** (#360): cell heights, a selected cell and the quick bar ([spec](spec/tracker.md)).
- **M6a1a: Tracker interactions and quick actions** (#367): presses the user can set, and more quick actions. Built after
  M6a1.
- **M6a2: General UI improvements** (#361): the Entry modal saves by itself, Back closes only the open dialog, and a
  desktop layout.
- **M6a3: Design update** (#362), with telling planned and done cells apart without relying on colour (#273).
- **M6a3a: Tracker changes after the phone test** (#390): fixes, the quick bar's new buttons, number buttons, a smaller
  selected cell and new defaults.
- **M6a4: Finishing touches, fixes and QA** (#374): the accessibility check by hand, the checks on real devices and their
  fixes, and leftovers.

**Done when:** every sub-epic is closed.

## M7: v1 release (outline)
Epic: #31.
- Decide on a domain (needs budget approval).
- Password reset by email, moved from M6 (user, 2026-12-23), with a free email provider that the user sets up
  ([ADR 0024](decisions/0024-auth-better-auth.md)). After the domain, which the provider needs to send to users.
- A privacy policy, moved from M6 (user, 2026-12-24), because it names the email provider.
- Retire the Tracker's Classic skin (user, 2026-12-25; *doing it before v1 is Claude's proposal*).
- README with a demo link and screenshots.
- CHANGELOG and a v1.0.0 tag.
- A portfolio case study.

**Done when:** the public URL is live, the demo link works, password reset's acceptance tests pass in CI, and
v1.0.0 is tagged.

## Later
- **M8: Theme editor and user themes.** Salvage from `archive/theme-js-2024` (see PRODUCT.md, Theming).
- **Linking targets across protocols** (P-34): tags or categories, so that statistics can combine targets from several
  protocols, which are separate since [ADR 0033](decisions/0033-targets-per-protocol.md).
- **Unpublish and update a published protocol** (P-36), in v2 (user, 2026-12-24).
<<<<<<< HEAD
- **More tiers with different limits per account,** in v2 (user, 2026-12-25,
=======
- **Tiers with different limits per account,** in v2 (user, 2026-12-25,
>>>>>>> origin/main
  [ADR 0038](decisions/0038-account-limits.md)). Whether a tier is paid is M9's decision.
- **Skins for the whole app** ([#376](https://github.com/Sebsterio/protocool/issues/376)), in v2 (user, 2026-12-24). Today
  there are two, for the tracker's grid only ([ADR 0040](decisions/0040-tracker-skins.md)), and Classic goes.
- **M9: Monetization.** Ads or paid sync, decided from usage data. The `can(user, feature)`
  check ([PRODUCT.md](PRODUCT.md#monetization-readiness-constraints-not-features)) is built with the first paid feature.
- **Performance, measure first:** React Compiler or list virtualisation only if profiling shows a need; real-user Web
  Vitals only with an error tracker, which doesn't exist (M5 delivered alerts from the server's log); build-time
  prerendering of public pages only if M7 adds a landing page (no SSR, [ADR 0031](decisions/0031-performance-no-ssr.md)).
- **Ongoing:** Dependabot opens monthly version updates (`.github/dependabot.yml`), and security updates at once. A weekly
  digest by a scheduled cloud task was planned and isn't built.
