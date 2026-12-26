# 0042. A log makes the level done

- Date: 2026-12-26
- Status: Accepted by the user. Open: whether the first log or the last ticked plan does it. This text takes the first.
- Supersedes in part: [0032](0032-entry-model.md) ("Details and level are independent")
- Spec: [M-12, M-13, M-32, Q-7](../spec/tracker.md), [Lines and level](../spec/general.md#lines-and-level)

## Context
Lines and the level were independent, so 9 of the 20 combinations of lines and level looked wrong: a workout with every
line logged could still look planned, or have no colour at all. Only the quick bar's Done set both. Planning a level for today
needed a switch in the Entry modal. The user mostly logs levels without lines, to track recovery, so that has to stay
one tap.

## Decision
- **An entry with a log has a done level:** the one that was set, or level 0 (intensity 0, no recovery, not rated).
- **It is worked out, not stored.** One function in the data layer returns the entry's level from `level` and `details`,
  and everything that shows, counts or copies a level uses it. `level` keeps what the user set. So unticking a line by
  mistake costs nothing, no write has to keep the two in step, and two devices can't leave an entry that breaks the rule.
- **The link goes one way.** A level never changes a line.
- **A press sets a done level, a long press a planned one,** on today and past days. On future days both plan it. The
  switch goes.
- **Done on an empty cell stores level 0,** which is the only case that stores it.

## Not chosen
- **The last ticked plan makes it done.** Pale would mean "not finished", but a skipped set would leave a real workout
  planned, without recovery. The same lines could look planned or done, depending on what came first (14 states, not
  12), and adding a plan to a done cell would have to store that it was done. A dashed line on a done cell with open
  plans shows the same without those costs.
- **Writing the done state into the level when a line is ticked.** Unticking couldn't bring the plan back.
- **A second tap on the level to plan it,** or a Done box on the level: the user chose the long press.
- **Storing the planned and the done intensity:** more data and more states, and nothing needs it.

## Consequences
- The stored shapes don't change: no migration, no new Dexie version, and the server isn't touched.
- Existing entries follow the rule at once. Cells with logs fill in, and a planned level with a log counts as done, with
  its recovery days, so past streaks can get longer.
- A device that still runs an older version of the app shows such entries by the old rule until it updates.
- A long press isn't visible, so the modal has a note about it, and assistive technology gets a description.
