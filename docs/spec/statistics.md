# Statistics
What the Statistics page shows. The user approved its design, linked in
[#30](https://github.com/Sebsterio/protocool/issues/30), on 2026-12-24; where the two differ, this file wins. Everything
marked (user) was decided on 2026-12-23 and 2026-12-24. Deeper analytics come later.

## What counts
- **S-1** *(retired: S-11 replaces it)*
- **S-2** *(retired: S-12 replaces it)*
- **S-11** The page has a streak (S-3), the share of plans completed (S-4), and for each target its volume (S-5) and its
  highest values (S-6). There is no streak per target: the tracker shows that already. (user)
- **S-12** Plans count only in S-4. Planned levels count nowhere, and neither do their recovery tails. (user)
- **S-7** The streak and the plans completed cover one protocol, the current one (user). Its hidden and archived targets
  count too. *(derived)* So switching protocols shows another streak. Combining protocols comes later (P-34).
- **S-8** Data the user chose to delete with its protocol or target (P-6, P-21) is gone from the statistics. Data the
  user chose to keep stays in them (user). An entry is left out when its target is neither in a saved protocol nor
  stored as archived ([ADR 0039](../decisions/0039-archived-targets.md)), such as one that P-35 kept. *(derived)*
  Deleting a protocol with its data leaves the targets archived from it earlier alone: the user chose to keep those.
  *(derived)*

## Streak
- **S-3** A day counts when the protocol has at least one of these on it: a log, a done level, or a recovery day of an
  earlier done level (T-7). A level is also done when all of its entry's lines are logs ([M-32](tracker.md)). Any other
  day ends the streak: recovery days are the only rest the streak allows. Today doesn't end it before the day is over.
  (user) *(everything below is derived)* A recovery day counts even when its cell holds something else, such as a
  planned level. Recovery days after today don't count yet, neither in the current nor in the longest streak. The page
  shows the current streak in days with its first day, the longest one with its dates, and a calendar of five weeks,
  Monday to Sunday, ending with this week. The calendar tells trained, recovering and other days apart, not by colour
  alone, and marks the days after today as none of these. Without a current streak the page shows 0 days and no first
  day; before the first training day it shows no longest streak either. Of two equally long streaks, the first is the
  longest. A day with training that is also a recovery day shows as trained. Entries dated after today don't count yet,
  here and in the other statistics.

## Plans completed
- **S-4** For each day, the done lines divided by all lines, logs included that were never planned: 4 logs and 2 open
  plans make 67%. Levels don't count. (user) *(everything below is derived)* A day without lines has no value. The chart
  shows the last 14 days, today included, and their total. Future days don't show. It says 100% only when every line is
  done. A line with only values of a removed metric (S-10) counts here.

## By target
- **S-9** A menu picks the target: the current protocol's targets in their order, hidden ones included, then
  **Archived**. *(everything below is derived)* Archived lists every archived target that has entries
  ([ADR 0039](../decisions/0039-archived-targets.md)), with its name as it was when it was archived, and its protocol's
  name when that isn't the current one, sorted by the target's name. The first target is picked when the page opens. A
  target without number metrics says that it has no numbers to chart.
- **S-5** Volume: a line's volume is the product of its number metrics, large numbers included, and a day's is the sum
  over its logs. Empty and zero values are left out of the product, so 3 sets of 10 with 0 kg count 30. A week runs
  from Monday to Sunday and adds up its days. (user) The rule is the same for every target, also where the product
  means little, as with minutes × km; other rules wait until users ask (user). *(everything below is derived)* Buttons
  switch between Daily, the last 14 days, and Weekly, the last 8 weeks with this week so far. A line with no value
  left has a volume of 0, and so has a day or a week without logs. Checkboxes don't count.
- **S-6** Highest per day: for one metric, the highest value in a day's logs (user). *(everything below is derived)*
  Buttons pick the metric; at first it is the last one that has values, such as kg. The chart covers the last 8 weeks
  (56 days, today included). Empty and zero values are left out here too, and a day with no value has no point.
- **S-10** Both use the target's current metrics. Values of a removed metric (M-21) don't count. *(derived)*
