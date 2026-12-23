# Tracker

## Grid
- **T-1** The timeline: columns are days, the past to the left, the future to the right.
- **T-2** On opening, today's column is in the middle. Exactly one column is today's. *(the last part is today)* After
  midnight the next day becomes today within a minute, or when the user comes back to the app, but not because a cell
  is clicked: the click opens the day that was clicked. *(derived)*
- **T-3** The timeline scrolls horizontally without end, in both directions.
- **T-4** Rows are the current protocol's targets, in protocol order, except hidden ones (P-22). Each row header shows
  the target's icon and name. *(derived)* The column has two states: narrow, the default, where a target with an icon
  shows its name only on hover, and expanded, where every name shows next to its icon. The corner cell above the row
  headers holds the button that switches between them; its icon is two chevrons that point apart (expand) or at each
  other (collapse) (user, 2026-12-23). The state is kept on the device (A-13). An expanded column is at most 30% of the
  screen's width or 250 px, whichever is lower, and its icons have 70% of their size in the narrow one. (user,
  2026-12-22) It is no wider than its longest name needs; a longer name wraps, and is cut after three lines. The day in
  the middle stays there when the column changes. *(the last two sentences are derived)*
  Assistive technology always gets the name (user, 2026-12-14).
- **T-5** Clicking a row header opens that target's editor. *(today)* In Duplicate's pick mode (D-1), row headers do
  nothing (user, 2026-12-12).
- **T-10** Cells and row headers are buttons: the keyboard can reach and activate each one, and each has a name that
  says its target, and for a cell its date and what it holds. After a dialog closes, focus returns to the cell or row
  header that opened it, or to the grid if that cell is no longer drawn. (user, 2026-12-14; *the names and the focus
  are derived*)
- **T-12** Tab goes through each link of the navigation, then the button in the corner cell, the row headers, the cells
  and the sync status. The row headers are one Tab stop and so are the cells: inside them the arrow keys move, up and
  down between row headers, in all four directions between cells. A cell that is out of view, or partly, scrolls into
  view, as far as needed and no further; the days go on without end (T-3). (user, 2026-12-23) *(everything below is
  derived)* At the first and the last row the focus stays. Tab returns to the row header or cell that had the focus
  last. When that cell's day isn't in full view, Tab goes to the same row on today or, when today isn't either, on the
  first day that is. When the focused cell is scrolled so far away that it is no longer drawn, the grid takes the
  focus, and an arrow key goes to the cell that Tab would. For assistive technology, the row headers are a toolbar and
  the cells a grid with a row per target.
- **T-11** A round button over the grid's bottom right corner always shows the sync status as an icon (user, 2026-12-23).
  *(everything below is derived)* It says the first of these that applies:
  - sync is off, in guest mode;
  - nothing syncs, because the app can't confirm the session (it ended, the app started offline, or the server
    turned a sync away). Sync now then looks the session up again;
  - the server refused changes, and how many;
  - changes aren't sent yet because the last sync failed, and how many;
  - changes are being sent; the icon turns while they are;
  - all changes are synced. The check for other devices' changes, every minute, doesn't show. When the last one failed,
    only the panel says so.

  While Sync now runs, it says that it is syncing instead, and the icon turns.

  The button opens a small panel that explains the status and, except in guest mode, offers **Sync now**. Escape, a
  click outside and moving the focus elsewhere close it. The button's name says the status, for assistive technology.
  The grid can scroll its last row clear of the button. On a phone, the Undo toast (M-17) can cover the button while it
  shows.

## Cells
- **T-6** Every cell with a level has a background colour, which shows the level's state: the theme's done colour or
  its planned colour (A-10). The two differ slightly (user, 2026-12-13). The cell's relief (how raised it looks) shows
  the intensity, in the same way for both states and in every theme. *(the split between colour and relief is today's,
  kept by the user's decision to leave the grid's look alone)* A cue besides colour comes later
  ([#273](https://github.com/Sebsterio/protocool/issues/273)).
- **T-7** Recovery tail: a level with a recovery of N days shades the same row's next N days. The tail starts at the
  entry's cell, in its colour, and fades with distance to the colour of an empty cell. A planned level's tail differs
  from a done level's tail in the same way their cells differ.
- **T-8** The cell's text shows its lines, one per line, with the values joined (e.g. `3-10-20`, checkboxes as Y/N).
  Keep today's value format; redesigning it belongs to a later epic, not M4a. A value the line doesn't have (M-4,
  M-21) shows as `?`, as in `3-?-20`. Logs and plans use different font styles, for example lighter or thinner for
  plans. At most 3 lines show; when there are more, "…" is appended. *(revisit after v1)* An entry with no lines
  shows no text. *(derived)*
- **T-9** A cell with its own level shows no tail. Where tails overlap, a done level's tail beats a planned one's;
  between tails in the same state, the one with the most recovery left wins. On a tie, the most recent entry's tail wins.
  *(the tie is today)*

## Entry modal
Clicking a cell opens the Entry modal for that target and day.

Header and notes:
- **M-1** The title is "Add entry" for an empty cell, and "Edit entry" otherwise.
- **M-2** The modal shows the target's name, the date and the target's description (if any).
- **M-3** A Notes box holds free text for this entry (this target on this day), not for the target. It takes several
  lines, up to 1000 characters. *(derived; today it is a single line)*

Details:
- **M-4** A list of lines. Each line has one input per metric (a number box or a checkbox, as the protocol defines it)
  and a Done box. A ticked line is a log; an unticked one is a plan. Number values are whole numbers from 0 to 999
  (P-27). A number box can be left empty: the line then has no value for that metric. An entry holds at most 20
  lines. *(the cap is derived)* A target with no metrics has no Details section. *(derived)*
- **M-5** An empty cell opens with no lines. Lines are optional: an entry can have a level and no lines.
- **M-6** Under the list, **Add log** shows on today and past days, and **Add plan** on today and future days. A new
  line is added at the end of the list, with the metrics' default values, and with Done ticked (log) or unticked (plan).
  *(the position is derived)*
- **M-7** Each line can be removed. *(derived from the 2020 app)* Each Remove button is named for its line ("Remove
  line 2"), so assistive technology can tell them apart (user, 2026-12-12). On screen it is always "×" (user,
  2026-12-14).
- **M-25** A line always stays on one row, however narrow the screen: a metric label that doesn't fit is cut with "…"
  (user, 2026-12-14). How the inputs fit on narrow phones is to be redesigned *(later)*.
- **M-8** On a future day, Done can't be ticked.
- **M-9** Plans don't expire: on a past day, plans stay plans, and the user can tick them done later.

Level:
- **M-10** The section lists the target's levels, each with its label and its recovery, and a Custom button. A target
  with no levels shows no level buttons. *(derived)* They form one row: Custom on the left, then the levels, then
  Clear level (M-14) on the right. When the row doesn't fit, all of it scrolls sideways (user, 2026-12-14).
- **M-21** An entry's level records which of the target's levels it is (its identity) and a copy of its intensity and
  recovery. Editing or deleting that level later doesn't change past entries, their cells or their tails. The modal
  marks the selected level by its identity, so two levels with the same intensity can't both look selected. A custom
  level (M-15) is linked to no level. Likewise, a line keeps its values for a metric that was removed later, stored
  but not shown, until its entry is saved again: Save writes only the current metrics' values, so a line never holds
  more than 3 (P-27). A metric added later has no value in existing lines: the modal shows an empty box (or an
  unticked checkbox), and Save stores a value only for an input the user changed: one whose final state differs from
  how it opened. *(the meaning of changed is derived)* When the target no longer has the entry's level (it was
  deleted, or the entry was copied from another target, D-2), the modal shows it as Custom, prefilled with its
  intensity and recovery, and saving it unchanged keeps it as it was.
- **M-11** An entry has at most one level, either planned or done. The selected level's button shows which:
  half-selected for planned, fully selected for done. A level that has no button of its own (a custom one, or one the
  target no longer has, M-21) shows on the Custom button in the same way (user, 2026-12-14). The level has no Done
  box.
- **M-12** Tapping a level sets it as the entry's level, saves the entry (with any other edits) and closes the modal.
  The day decides the level's state:

  | Day | A tap sets the level as |
  |---|---|
  | Past | done |
  | Today | planned or done, as the switch says (M-13) |
  | Future | planned |

  Levels can't be planned for the past or done in the future. A level planned earlier stays planned after its day
  passes, like plans in the details; tapping a level then logs it as done. *(the last part is derived)* A Save that
  leaves the level untouched keeps its state, for a custom level too. *(derived)* For a planned level that has no
  button to tap, see M-23.
- **M-13** On today's cells only, the section has a **Planning / Logging** switch. It starts at Logging each time the
  modal opens. *(the starting position is derived)*
- **M-14** When the entry has a level, a **Clear level** button, shown as "×" (user, 2026-12-14), removes it, saves
  and closes the modal. If the entry then holds nothing (no lines, no notes), it is deleted. *(the deletion is
  derived)*
- **M-15** **Custom** shows inputs for an intensity (0–10) and a recovery (0–14 days) instead of the level buttons, in
  the same row, and Save writes them. Tapping Custom again saves them straight away, like a level tap (M-12): it saves
  the entry, with any other edits, and closes the modal. Save does the same while the inputs show (user, 2026-12-14).
  If the inputs are as they opened, the tap writes nothing and only brings the level buttons back. *(derived)* An "×"
  to the right of the inputs discards what was typed there and brings the level buttons back; the modal stays open
  (user, 2026-12-14). While the inputs show, this "×" takes the place of Clear level's, and its accessible name says
  what it does. *(derived)* The change slides: the levels move out to and in from the right, the inputs to and from
  the left, and the Custom button doesn't move (user, 2026-12-14). Nothing slides when the device asks for reduced
  motion. *(derived)* Their state follows M-12: past done, future planned, today as the switch says. *(derived)* If
  one of the two inputs is left empty, Save writes it as 0 (user, 2026-12-12); with both empty, Save keeps the stored
  level. *(the second part is today)* Clear level (M-14) is how to remove a level.
- **M-16** Assistive technology announces the selected level, whether it is planned or done, and the switch's position.
  *(derived from the WCAG 2.2 AA target)*

Buttons:
- **M-17** **Delete** removes the whole entry at once, without confirmation. It is disabled for an empty cell. A
  prominent toast then summarizes what was deleted (its lines, level and notes), with two buttons: **Undo**, which
  restores the entry, and **Dismiss**, which closes the toast. *(the toast's lifetime is derived: 10 seconds, or until
  dismissed)* If something newer has replaced the deletion by then, such as an entry saved in that cell on another
  device, Undo writes nothing and the toast says so (user, 2026-12-12). Delete never asks, even when the entry changed
  elsewhere after the modal opened (M-24): it removes the entry as it is now, and the toast and Undo use that version.
  If the entry was already deleted elsewhere, Delete writes nothing and closes the modal without a toast. *(the last
  two sentences are derived)*
- **M-18** **Duplicate** copies the entry to another cell (see Duplicate). It is disabled for an empty cell.
- **M-19** **Cancel** closes the modal and discards the edits. Escape does the same (user, 2026-12-12).
- **M-20** **Save** saves the edits and closes the modal.
- **M-24** When the entry changed elsewhere (on another device or in another tab) after the modal opened, the app warns
  before overwriting it (user, 2026-12-12). This covers everything that saves the entry: Save, a level tap (M-12),
  Clear level (M-14), Mark done (M-23) and Duplicate (D-5). An entry created in or deleted from that cell meanwhile
  counts as a change. The warning has two buttons:
  - **Overwrite** carries out the action over the version the warning was about, and then goes on as usual (closes the
    modal, or starts pick mode). If the entry changed yet again meanwhile, the app warns again.
  - **Cancel** writes nothing and returns to the modal as it was before the action, with the edits kept.

  An action with nothing to write never warns: a modal that opened empty and is still empty writes nothing, whatever
  the cell holds by now, and neither does an emptied one whose entry is already gone (M-22). *(everything after the
  first sentence is derived)*
- **M-26** When two devices change the same cell before they sync, the later edit wins as a whole, and the other is lost
  without a message. Accepted for v1. (user, 2026-12-23)
- **M-22** An entry with no lines, no level and no notes is never stored. Save on an empty cell writes nothing, and
  saving an entry that has become empty deletes it. Lines that hold only values of removed metrics (M-21) still count,
  so such an entry can be deleted even when its cell shows no text. *(derived)*
- **M-23** When the entry's level is planned and isn't one of the target's levels (a custom level, or a level the
  target no longer has, M-21), a **Mark done** button next to it, on today and past days, marks it done and keeps its
  intensity and recovery (user, 2026-12-12). Like a level tap, it saves and closes the modal. *(derived)* It sits in
  the level row, after the Recovery input (user, 2026-12-14).

## Duplicate
- **D-1** Duplicate hides the modal and puts the grid in pick mode; the next cell clicked, in any row, is the
  destination. Pick mode shows a banner ("Pick a day to copy to") with **Cancel**; Escape also cancels. Either way, the
  source's modal returns. Leaving the Tracker also cancels pick mode (user, 2026-12-12), and then the source's modal
  doesn't return. *(derived: the source's edits are already saved, D-5)* Row headers do nothing in pick mode (T-5).
- **D-2** The modal reopens on the destination, prefilled with a copy of the source's lines, level (with its state) and
  notes. Nothing is written until Save; Cancel leaves the destination as it was. In another target's row, each value goes
  to the destination's metric with the same label (case-insensitive) and type, and values with no such metric are
  skipped (user, 2026-12-12). The level is copied as recorded (M-21), so it may open as Custom there.
- **D-3** If the destination already holds an entry, the app asks for confirmation; saving replaces it.
- **D-4** The copy keeps every state, except on a future day, where logs become plans and a done level becomes
  planned. *(derived)*
- **D-5** Duplicate first saves the source's unsaved edits, then copies the saved entry, so the copy matches what was on
  screen. (Today it copies the last saved entry and loses the edits.)
- **D-6** When the copy skipped values (D-2), Save shows a toast like M-17's: it says what was skipped, **Undo**
  restores the destination as it was before the copy, and **Dismiss** closes it (user, 2026-12-12). *(showing it on
  Save, so Undo has something to undo, is derived)* If the destination changed again after that Save, Undo writes
  nothing and the toast says so. *(derived from M-17)*

## Quick level *(later)*
Sets a level from the grid without opening the modal.
- **Q-1** Quick level is a Tracker mode. While it is on, a click on a cell applies Q-2 to Q-4 instead of opening the
  Entry modal. A toggle on the tracker turns it on and off, and Escape also turns it off. *(the toggle and Escape are
  derived)* (A double click would delay every single click, and a long press fights scrolling on touch screens; a mode
  also works from the keyboard.)
- **Q-2** On a today or past cell with a planned level, it marks the level done.
- **Q-3** On any other cell (no level, or a done level), it steps through the target's levels in order, then back to
  none. The new level is done on today or a past day, and planned on a future day. *(derived: the return to none, and
  the day rule)*
- **Q-4** On a future cell with a planned level, it steps to the next level, because the level can't be marked done.
  *(derived)*
- **Q-5** Lines and notes stay as they are.

## Open questions
- None for v1. *(later)* T-8's value format, in another epic.
- Settled elsewhere: switching protocols keeps every entry, and each protocol's targets have their own history
  ([P-5](protocols.md), P-13); deleting a target: P-21; editing metrics or levels: M-21.
