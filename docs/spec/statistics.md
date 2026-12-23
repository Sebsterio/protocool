# Statistics
What the Statistics page shows. The user approved its design, linked in
[#30](https://github.com/Sebsterio/protocool/issues/30), on 2026-12-24; where the two differ, this file wins. Everything marked (user) was decided on 2026-12-23 and 2026-12-24.
Deeper analytics come later.

## What counts
- **S-1** The page has a streak (S-3), the share of plans completed (S-4), and for each target its volume (S-5) and its
  highest values (S-6). There is no streak per target: the tracker shows that already. (user)
- **S-2** Plans count only in S-4. Planned levels count nowhere, and neither do their recovery tails. (user)
- **S-7** The streak and the plans completed cover one protocol, the current one (user). Its hidden and archived targets
  count too. *(derived)* So switching protocols shows another streak. Combining protocols comes later (P-34).
- **S-8** Data the user chose to delete with its protocol or target (P-6, P-21) is gone from the statistics. Data the
  user chose to keep stays in them (user).

## Streak
- **S-3** A day counts when the protocol has at least one of these on it: a log, a done level, or a recovery day of an
  earlier done level (T-7). Any other day ends the streak: recovery days are the only rest the streak allows. Today
  doesn't end it before the day is over. (user) *(everything below is derived)* A recovery day counts even when its cell
  holds something else, such as a planned level. The page shows the current streak in days with its first day, the
  longest one with its dates, and a calendar of the last five weeks, Monday to Sunday, that tells trained, recovering
  and other days apart, not by colour alone.

## Plans completed
- **S-4** For each day, the done lines divided by all lines, logs included that were never planned: 4 logs and 2 open
  plans make 67%. Levels don't count. (user) *(everything below is derived)* A day without lines has no value. The chart
  shows the last 14 days, today included, and their total. Future days don't show.

## By target
- **S-9** A menu picks the target: the current protocol's targets first, then **Archived**. *(everything below is
  derived)* Archived lists every target with entries that is in no saved protocol, with its name as it was when it was
  archived, and its protocol's name when that isn't the current one. The first target is picked when the page opens. A
  target without number metrics says that it has no values to chart.
- **S-5** Volume: a line's volume is the product of its number metrics, and a day's is the sum over its logs. Empty and
  zero values are left out of the product, so 3 sets of 10 with 0 kg count 30. A week runs from Monday to Sunday and
  adds up its days. (user) The rule is the same for every target, also where the product means little, as with minutes ×
  km; other rules wait until users ask (user). *(everything below is derived)* Buttons switch between Daily, the last 14
  days, and Weekly, the last 8 weeks with this week so far. A line with no value left has no volume. Checkboxes don't
  count.
- **S-6** Highest per day: for one metric, the highest value in a day's logs (user). *(everything below is derived)*
  Buttons pick the metric. The chart covers the last 8 weeks. Empty and zero values are left out here too.
- **S-10** Both use the target's current metrics. Values of a removed metric (M-21) don't count. *(derived)*
