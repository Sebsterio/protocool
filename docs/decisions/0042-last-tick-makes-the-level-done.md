# 0042. The last tick makes the level done

- Date: 2026-12-26
- Status: Accepted (user)
- Supersedes in part: [0032](0032-entry-model.md) ("Details and level are independent")
- Spec: [M-12, M-13, M-32, Q-7](../spec/tracker.md), [Lines and level](../spec/general.md#lines-and-level)

## Context
Lines and the level were independent, so a workout with every line logged could still look planned, or have no colour at
all. Only the quick bar's Done set both. Planning a level for today needed a switch in the Entry modal. The user mostly
logs levels without lines, to track recovery, so that has to stay one tap.

## Decision
- **An entry whose lines are all logs has a done level:** the one that was set, or level 0 (intensity 0, no recovery, not
  rated). While a plan is open, the level stays as it was, so pale means that the workout isn't finished.
- **It is worked out, not stored.** One function in the data layer returns the entry's level from `level` and `details`,
  and everything that shows, counts or copies a level uses it. `level` keeps what the user set. So unticking a line by
  mistake costs nothing, and two devices can't leave an entry that breaks the rule.
- **No exceptions.** A plan added to a cell that is done only through its lines makes it planned again, until that plan is
  ticked or removed.
- **The link goes one way.** A level never changes a line.
- **A press sets a done level, a long press a planned one,** on today and past days. On future days both plan it. The
  switch goes.
- **Done on an empty cell stores level 0.**

## Not chosen
- **The first log makes it done** (Claude's recommendation). A skipped set couldn't leave a real workout planned, and the
  lines alone would decide (12 states, not 14). The user chose the last tick.
- **Writing the done state into the level at the last tick.** Unticking couldn't bring the plan back.
- **Keeping such a cell done when a plan is added,** by storing its level as done in that write. The user first wanted
  this, and dropped it: it was the only side effect of a change to the lines.
- **A second tap on the level to plan it,** or a Done box on the level: the user chose the long press.
- **Storing the planned and the done intensity:** more data and more states, and nothing needs it.

## Consequences
- The stored shapes don't change: no migration, no new Dexie version, and the server isn't touched.
- Existing entries follow the rule at once. Cells with only logs fill in, and their planned levels count as done, with
  their recovery days, so past streaks can get longer.
- After a skipped set, the cell stays planned, without recovery, until the user presses the level, presses Done or
  removes the open plan.
- Cells with the same lines can look planned or done, depending on how the level was set.
- A device that still runs an older version of the app shows such entries by the old rule until it updates.
- A long press isn't visible, so the modal has a note about it, and assistive technology gets a description.

## Diagrams
What a cell can hold, how it looks in the Vivid skin and what moves it, on today's cells. The rows are the level and the
columns are the lines. Blue arrows are Done.

**Before:** 20 states. The coloured captions mark the ones that looked wrong or misleading.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/tracker-cells-before-dark.png">
  <img alt="Map of 20 cell states before this decision. Lines and level change independently; only Done sets both. Nine states are marked, such as every line logged while the cell still looks planned." src="../diagrams/tracker-cells-before-light.png">
</picture>

**After:** 14 states. Ticking the last plan moves a cell from no level or a planned level to a done one. Unticking a line or
adding a plan goes back the same way, unless the user set the level as done.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../diagrams/tracker-cells-dark.png">
  <img alt="Map of 14 cell states after this decision. A cell with only logs is always done: with the planned level, or with level 0 if it had none." src="../diagrams/tracker-cells-light.png">
</picture>

Interactive versions, with past and future days and every action: [before](../diagrams/tracker-cells-before.html) and
[after](../diagrams/tracker-cells.html). GitHub shows their code, so download them and open them in a browser. They will run
on the docs site ([#508](https://github.com/Sebsterio/protocool/issues/508)).
