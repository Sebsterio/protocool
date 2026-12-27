# Tracker

## Grid
- **T-1** The timeline: columns are days, the past to the left, the future to the right.
- **T-2** On opening, today's column is in the middle. Exactly one column is today's. *(the last part is today)* After
  midnight the next day becomes today within a minute, or when the user comes back to the app, but not because a cell
  is clicked: the click opens the day that was clicked. *(derived)*
- **T-3** The timeline scrolls horizontally without end, in both directions.
- **T-4** Rows are the current protocol's targets, in protocol order, except hidden ones (P-22). Each row header shows
  the target's icon and name. *(derived)* The column has two states: expanded, the default (user, 2026-12-26), where
  every name shows next to its icon, and narrow. In the narrow one, the cell height (A-20) decides when a target with
  an icon shows its name (user, 2026-12-24): at height 1 never, at heights 2 and 3 on hover, when the icon shrinks to
  make room, and for the selected cell's row as T-17 says. The corner cell above the row headers holds the button that switches between
  them; its icon is two chevrons that point apart (expand) or at each other (collapse) (user, 2026-12-23). The state is
  kept on the device (A-13). An expanded column is at most 30% of the screen's width or 250 px, whichever is lower, and
  its icons have 70% of their size in the narrow one. (user, 2026-12-22) It is no wider than its longest name needs; a
  longer name wraps, and is cut after three lines. The day in the middle stays there when the column changes. *(the
  last two sentences are derived)* At the start, the expanded Tracker's grid shows once the
  names are there, so that the days don't jump aside. *(derived)* Assistive technology always gets the name (user,
  2026-12-14).
- **T-5** Clicking a row header opens that target's editor. *(today)* In Duplicate's or Move's pick mode (D-1,
  D-8), row headers do nothing (user, 2026-12-12).
- **T-10** Cells and row headers are buttons: the keyboard can reach and activate each one, and each has a name that
  says its target, and for a cell its date, whether that is today, and what it holds, a recovery too. After a dialog closes, focus returns to the cell or row
  header that opened it, or to the grid if that cell is no longer drawn. After the Entry modal closes, focus goes to
  its cell, also when the quick bar opened it, and when pick mode starts from the quick bar, to the source's cell. (user,
  2026-12-14; *the names and the focus are derived*) When what the selected cell's name says it holds changes, for example
  by an action of the quick bar, assistive technology hears it. *(derived from the WCAG 2.2 AA target)*
- **T-12** Tab goes through each link of the navigation, then the Today button in the Vivid skin (T-23), the button in
  the corner cell, the row headers, the cells, the quick bar while it shows (Q-6) and the sync status. Enter and Space
  count as a press (T-14). The row headers are one Tab stop and so are the cells: inside them the arrow keys move, up
  and down between row headers, in all four directions between cells. A cell that is out of view, or partly, scrolls
  into view, as far as needed and no further; the days go on without end (T-3). (user, 2026-12-23; *the Today button's
  place is derived*) *(everything below is derived)* At the first and the last row the focus stays. Tab returns to the
  row header or cell that had the focus last. When that cell's day isn't in full view, Tab goes to the same row on today
  or, when today isn't either, on the first day that is. When the focused cell is scrolled so far away that it is no
  longer drawn, the grid takes the focus, and an arrow key goes to the cell that Tab would. For assistive technology,
  the row headers are a toolbar and the cells a grid with a row per target.
- **T-11** A round button over the grid's bottom right corner always shows the sync status as an icon (user, 2026-12-23).
  *(everything below is derived)* It says the first of these that applies:
  - sync is off, in guest mode;
  - nothing syncs, because the app can't confirm the session (it ended, the app started offline or the server
    was slow to answer, or it turned a sync away). Sync now then looks the session up again;
  - the server refused changes, and how many;
  - changes aren't sent yet because the last sync failed, and how many;
  - changes are being sent; the icon turns while they are;
  - all changes are synced. The check for other devices' changes, every minute while the app is on the screen, doesn't
    show. When the last one failed, only the panel says so. In a hidden app there is no such check: it sends unsent
    changes at once, tries that again every minute, and syncs when it is on the screen again (user, 2026-12-25).

  While Sync now runs, it says that it is syncing instead, and the icon turns.

  The button opens a small panel that explains the status and, except in guest mode, offers **Sync now**. Escape, a
  click outside and moving the focus elsewhere close it. The button's name says the status, for assistive technology.
  The grid can scroll its last row clear of the button. While the quick bar shows, the button and any toast sit above
  it, and a toast covers the button entirely (user, 2026-12-24).

## Cells
- **T-6** Every cell with a level has a background colour, which shows the level's state: the theme's done colour or
  its planned colour (A-10). A planned level also has a dashed border inside the pill, a few pixels from its edge, so
  that it doesn't take colour to tell the two apart, also in a cell without text (user, 2026-12-24). No stripes and no
  icons for the intensity (user, 2026-12-24). One colour serves every intensity, which the two skins (A-24) show like
  this:

  | | Classic | Vivid |
  |---|---|---|
  | Done | the pill's relief (how raised it looks), with a thin solid border *(user, 2026-12-25)* | a strong fill, with an inset shadow that gets deeper |
  | Planned | the same relief; the dashed border keeps one thickness *(derived)* | a pale fill without relief; the dashed border gets thicker |

  (user, 2026-12-24) Intensity 0 has the weakest look, and everything above 3 looks like 3. *(derived)* The state is
  the one of M-32, so a cell whose lines are all logs always looks done.
- **T-7** Recovery tail: a level with a recovery of N days shades the same row's next N days. The tail starts at the
  entry's cell, in its colour, and fades with distance to the colour of an empty cell; in Vivid (A-24), where empty
  cells have no box, to the page's background. In Classic, a planned level's tail differs from a done level's in colour
  only (user, 2026-12-26: the skin is deprecated, so it may miss A-14 here).
  In Vivid a planned level's tail isn't shading but a single dashed line through its days (user, 2026-12-24), and a tail
  starts at the entry's pill, without a gap (user, 2026-12-24). In Vivid, a done level's tail that a pill with its own
  level cuts off also fills the gap before that pill; a planned level's line stops at the edge of its last cell.
  *(derived)*
- **T-8** The cell's text shows its lines, one per line, with the values joined by dots, as in `3·10·20` (user,
  2026-12-24), and checkboxes as Y or N. There is a little space around the dots, as in 3 · 10 · 20 (user,
  2026-12-26). On a phone, a longer line has less of it, dots counted: half at 8 characters, such as `10·10·10`, a
  trace at 9, and none from 10 on (user, 2026-12-26). From 10 characters on, such as `100·10·100`, a line's text is
  also smaller, in steps, each line by its own length; the selected cell's text never is (T-16) (user, 2026-12-26). In
  Classic, whose days are as narrow on a wide screen, both apply there too, except in the selected cell. *(derived)* The
  text is in the middle of the pill. Beside a speech bubble or a count of hidden lines it moves to the left, halfway to
  the middle of the room they leave, and further only if the line needs it. (user, 2026-12-26) A value the line doesn't have
  (M-4, M-21) shows as `?`, as in `3·?·20`. Logs and plans use different font styles, for example lighter or thinner
  for plans. As many lines show as the cell height allows (A-20): 1, 2 or 3. The rest are hidden, and a sign in the
  pill's bottom right corner says so; a line that is too long is cut with "…" (user, 2026-12-24). The sign is the
  number of hidden lines, such as "+2", because "…" already ends a cut line. *(derived)* An entry with no lines shows
  no text. *(derived)*
- **T-9** A cell with its own level shows no tail, except in the gaps beside its pill in Vivid (T-7). Where tails
  overlap, a done level's tail beats a planned one's; between tails in the same state, the one with the most recovery
  left wins. On a tie, the most recent entry's tail wins. *(the tie is today)*
- **T-13** The coloured box inside a cell is its *pill*. An entry with a note shows a speech bubble in the pill's top
  right corner (user, 2026-12-24), also when it has nothing else. *(the last part is derived)* A done level's inset
  shadow falls on the speech bubble too (user, 2026-12-26). In Vivid the speech bubble and the count of hidden lines (T-8)
  are at the same distances from the edges in every cell that isn't selected, 4.5 px from the side and 4 px from the top
  or bottom, except that a planned level's speech bubble is nearer the corner, on the dashed border, which stops before
  both signs (user, 2026-12-26). On a phone the signs of a cell without a level are 1 px nearer the side, so that
  12·10·100 fits beside them. *(derived)*
- **T-23** In the Vivid skin (A-24), the days' month shows as a bold title over the grid, with a **Today** button that
  brings today's column back to the middle. Empty cells have no box, a thin line separates the rows, a cell with a plan
  but no level has a thin dashed outline (with only logs it has a level, M-32), the dates are larger, and today's is on
  a filled circle. (user, 2026-12-24, who approved the drawing) While the user picks a destination for Duplicate or Move
  (D-1), every empty cell shows a neutral grey tile (user, 2026-12-24); for Move only in the entry's own row, because
  the others can't be picked (D-8), and a recovery tail stays visible over the tile *(derived)*. The tile under the
  mouse is in a pale tone of the theme's colour (D-1; user, 2026-12-26, who chose the drawing). *(everything below is
  derived)* The month is that of the day in the middle, with the year when it isn't this year's. The columns are 102 px
  wide at 100%, and 146 px on a wide screen; Classic keeps A-19's 90 px.
- **T-24** The navigation bar stays on the screen while the Tracker scrolls, also on a phone, whose browser hides its
  own bar (user, 2026-12-24).

## Selecting a cell
- **T-14** A press on a cell that isn't selected selects it, also while another cell is selected. A press on the
  selected cell deselects it, unless Settings gives that press another function (T-19). At most one cell is selected.
  (user, 2026-12-24) *(everything below is derived)* While the quick bar shows another view than the quick actions
  (Q-6), a press on the selected cell first brings the quick actions back, as Escape does (Q-10). The second press can
  come at any time, so selecting never waits for a double press. A press is long after 0.375 seconds (user, 2026-12-26), and
  moving the finger to scroll cancels it. A long press doesn't also count as a press. After a cell is deselected by touch, it looks
  like any other cell again (user, 2026-12-24): what hovering shows appears only where the device can hover.
- **T-15** The selection ends with Escape, **Close** in the quick bar (Q-14), a press outside the grid, a press on the
  selected cell (T-14), and when the Entry modal closes. While a cell is selected, the arrow keys select the cell they
  go to. Tab keeps the selection and goes to the quick bar. (user, 2026-12-24) *(everything below is derived)* While no
  cell is selected, the arrow keys move only the focus, so the grid can be crossed without the quick bar. While the
  selection moves, the quick bar stays in place and only its content changes. A press on the dates or on the empty space
  beside the cells also ends the selection, because on a phone the grid fills the page. Any other press on the quick
  bar, on a toast or on the sync status doesn't, except Undo of a Duplicate or Move (D-7). A press on a row header ends
  it and opens the target's editor (T-5). In Duplicate's or Move's pick mode a press picks the destination at once and
  nothing is selected (D-1). Leaving the Tracker ends the selection. When the selection changes or ends, what was typed
  in the quick bar and not confirmed is dropped.
- **T-16** The selected cell's pill grows over part of its neighbours: to 1.12 times the cell's width and 1.15 times
  its height, and further when its lines need it: to the height of all lines and the width of the longest, each up to
  25% of the screen. In Vivid (A-24) at cell height 1, two lines fit without growing further, and in Classic, whose
  rows are lower, one. Its text is 30% larger than in the other cells (user, 2026-12-26). The 1.12, the 1.15, the 25%
  and the 30% are each one value in the code. (user, 2026-12-24, and 2026-12-25 for the 1.12 and the 1.15; *how many
  lines fit is derived*) *(everything below is derived)* Where 25% of the screen is less than that, as for the width
  on a phone or the height of a phone on its side, the pill can grow to 1.75 times the cell's width, so that
  even `99999·100·100` fits without smaller text (user, 2026-12-26), and to 1.15 times its height. In Vivid its speech bubble is 20% larger
  than in the other cells and its count 10% (user, 2026-12-26). A cell under the mouse grows too, but less than the selected one. An
  entry with many lines can cover all of the cell below it. It never shows fewer lines than it would unselected, so on
  a low screen it can be a little higher than that. What still doesn't fit is cut and signed as in T-8. The pill stays
  below the dates, and the grid scrolls as far as needed to show it in full, clear of the sidebar and the quick bar.
  On a low screen, such as a phone on its side, the quick bar is lower and the grid leaves less room below it; in
  Vivid at the tallest cells, part of the pill can still be covered there. Nothing is animated when the device asks
  for reduced motion.
- **T-17** The selected cell's row header grows to 1.15 times its height, and its date to 1.12 times its width, as in
  T-16, over part of their neighbours. In the narrow sidebar, that row header shows the target's name under its icon
  at every cell height. Its icon is visibly larger than in the other rows, as far as the row header's width and height
  and the name leave room, and never touches its edges. (user, 2026-12-24, and 2026-12-25 for the sizes) *(derived)*
  At cell height 1 the row header grows to 4/3 of its height, or the name and the larger icon would have no room. In
  Classic at cell height 1 the icon may be only slightly larger, and at cell heights 1 and 2 the name takes one line.
  In the expanded sidebar the icon is larger too. What hover does, the keyboard's focus does too. *(today)*
- **T-18** Assistive technology announces that a cell is selected, and the quick bar's name says which cell it is for.
  *(derived)*

## Interaction functions
What the presses that the user can set do (T-19). Each function works on the pressed cell, at once.
- **T-19** Three presses can be set in Settings (A-21), each to one of the functions of T-20 or to nothing (user,
  2026-12-24):

  | Press | Default |
  |---|---|
  | A press on the selected cell | Deselect (T-14); only this press has it as a choice |
  | A long press on a cell that isn't selected | Edit |
  | A long press on the selected cell | Edit |

  The first press, a press on another cell, moving with the arrow keys and closing the Entry modal can't be set. On
  the keyboard, Shift+Enter does what a long press on that cell does. In pick mode (D-1) there are no long presses.
  *(everything after the table is derived)*
- **T-20** The functions are (user, 2026-12-24):
  - **Cycle level:** T-21.
  - **Done all:** the same as the quick bar's Done (Q-7), its level included. *(the level is derived)*
  - **Done next:** ticks the entry's first line that isn't done. With the last one, the cell is done (M-32).
  - **Duplicate** and **Move:** D-7 and D-8.
  - **Note:** Q-13.
  - **Edit:** opens the Entry modal.
- **T-21** **Cycle level** changes the entry's level by one step and leaves its lines and notes as they are. It takes
  over the rules of the retired Quick level mode. *(derived)*
  - On today or a past day, a planned level becomes done.
  - Otherwise it goes to the target's next level in order, and after the last one to None (M-14). From no level, from
    level 0 (M-32), or from a level that isn't one of the target's (M-21), it goes to the first.
  - The new level is done on today and past days, and planned on future days, as with a normal press (M-12).
  - For a target without levels, a planned level still becomes done on today or a past day. Otherwise there is nothing to
    do (T-22).
- **T-22** Cycle level, Done all and Done next show a toast that says what changed, with **Undo**, as in Q-11. Undo takes
  back only the last change. A function that has nothing to do, such as Done next on an empty cell or on a future day,
  changes nothing and says so in a toast. That toast never replaces one with Undo. A long press on a cell that isn't
  selected leaves the selection as it is, with these exceptions: Note selects the cell, Duplicate and Move end the
  selection and go on as in D-7, and after Edit it ends when the modal closes (T-15). *(derived)*

## Entry modal
Edit in the quick bar (Q-12) opens the Entry modal for the selected cell's target and day. So can a press or a long
press (T-19).

Saving:
- **M-30** The modal has no Save button: it stores every edit itself, and only the part that was edited, over the entry
  as it is stored by then (user, 2026-12-24). *(everything below is derived)* The parts are the lines together, the
  level, and the notes. A tick, a new or removed line and a level are stored at once. A number and the notes are stored
  when the user leaves the field, one second after the last key, when the modal closes, and when the app goes to the
  background. The Custom inputs (M-15) are stored only with a tap on Custom and when the modal closes, because both make
  one level. Storing never blocks the modal. A modal in which nothing was edited writes nothing. When a write fails, the
  app says so and the edits stay in the modal; the next edit, or closing, tries again. When closing fails to store them,
  the app asks, with three buttons: **Try again**, **Close without saving**, and **Cancel**, which returns to the modal.
- **M-28** After the modal closes, a toast says that the entry was saved, with **Undo**, **×** and **Don't show again**,
  which turns this toast off until the user turns it on again in Settings ([A-36](general.md)). When the edits emptied
  the entry, the toast says what was deleted instead, as in M-17, and can't be turned off. (user, 2026-12-26)
  *(everything below is derived)* Without an edit there is no toast. Undo restores the entry as it was when the modal
  opened: all edits of one opening are one step. It never takes back a change from elsewhere: once the modal shows one
  in a part, or one was overwritten (M-24), Undo goes back to that version of the part. M-17's rules for Undo apply.
  Opening the modal ends an earlier toast about the same cell.
- **M-33** Ctrl+Z, or Cmd+Z on a Mac, takes back the last step, one step only, and has no time limit: it works until the
  next step, also after the toast has gone or without one (user, 2026-12-26). Steps are the edits of one opening of the
  modal, everything that has a toast with Undo, and Level, Log/Plan and Note in the quick bar, which show no toast. The
  keys work only on the Tracker. When the step has no toast on screen, a short message then names the cell ("Undone:
  Chest, Thu Mar 12"). (user, 2026-12-26) *(everything below is derived)* That message never replaces a toast with Undo.
  Edits that the modal stores before a pick (D-1) are a step too, without a toast.
  In a text field, and while a dialog is open, the keys take back the typing instead. If the cell has changed since,
  or its target was deleted with its data (P-6, P-21), M-17's rule applies: nothing is written, and the app says so. A reload, and another account's data, end the step.
- **M-29** While the modal is open, sync doesn't send its entry. Every other change is sent, and changes from elsewhere
  still arrive. The hold ends when the modal closes, when the app goes to the background and after 30 seconds without
  input. (user, 2026-12-24) *(everything below is derived)* The next input starts it again. When it ends, a sync starts.
  It covers all tabs of the browser where the browser can share it between them, and otherwise the tab with the modal.
  If the app is closed during a hold, the entry is sent at the next start. For the sync status (T-11), a change that is
  held back is being sent. The first sync after a guest logs in (A-27) waits for the hold to end. Another tab can still open and change the same entry (M-24).

Header and notes:
- **M-1** The title is "Add entry" for an empty cell, and "Edit entry" otherwise. It doesn't change while the modal is
  open. *(the second sentence is derived)*
- **M-2** The modal shows the target's name, the date and the target's description (if any).
- **M-3** A Notes box holds free text for this entry (this target on this day), not for the target. It takes several
  lines, up to 1000 characters. *(derived)*

Details:
- **M-4** A list of lines. Each line has one input per metric (a number box or a checkbox, as the protocol defines it)
  and a Done box. A ticked line is a log; an unticked one is a plan. Number values are whole numbers from 0 to 999,
  and those of a large number from 0 to 99,999 (P-27). A number box can be left empty: the line then has no value for
  that metric. An entry holds at most 20 lines. *(the cap is derived)* A target with no metrics has no Details
  section. *(derived)*
- **M-5** An empty cell opens with no lines. Lines are optional: an entry can have a level and no lines.
- **M-6** Under the list, **Add log** shows on today and past days, and **Add plan** on today and future days. A new
  line is added at the end of the list, with the metrics' default values, and with Done ticked (log) or unticked (plan).
  *(the position is derived)* When the lines are too many for the screen, the modal then scrolls until these buttons
  are fully visible (user, 2026-12-26).
- **M-7** Each line can be removed, with a button at the left end of its row (user, 2026-12-24). *(that it can is
  derived from the 2020 app)* Each Remove button is named for its line ("Remove line 2"), so assistive technology can
  tell them apart (user, 2026-12-12). On screen it is always "×" (user, 2026-12-14), drawn as
  an icon, here and in the quick bar (user, 2026-12-26).
- **M-31** A tap on a line's number box shows one row of buttons for it: **−5**, **−1**, **+1** and **+5**. For a
  large number (P-27) they are **−1000**, **−100**, **−10**, **+10**, **+100** and **+1000** (user, 2026-12-26). A
  second tap on the box opens the on-screen keyboard. No arrows above or below a number, and no swiping to change it.
  The number boxes of a new line in the quick bar (Q-9) work in the same way. (user, 2026-12-24) The Custom level's
  inputs have arrows beside them instead (M-15). While the on-screen keyboard is open, a tap on another text or number
  field keeps it open (user, 2026-12-25). *(everything below is derived)* On another number box, that one tap shows
  the box's row and types in it. A tap on a checkbox still closes the keyboard. One row serves all boxes and is for
  the one tapped last. In the modal it shows under the line that the box belongs to. In the quick bar it shows above
  the inputs, and the bar gets higher, as for the note. It leaves when the focus leaves the number boxes and the row.
  The buttons stop at the box's limits, and an empty box counts as 0. A press on one counts as typing in the box
  (M-30). A physical keyboard types in the box at once, and with a mouse one click is enough to type. Each button's
  name says the number that it changes, for assistive technology. The up and down keys change a number by 1, and a
  large number by 10. The protocol editor's number boxes stay as they are. When the row comes, the box stays where it
  is on the screen, so that the second tap finds it, and a double tap on the box presses no button. The box can still
  move when the row above it goes and the lines have no room to scroll, or when its line is at the bottom edge and the
  row has to scroll into view. A click by assistive technology, without a finger or a mouse, opens the on-screen
  keyboard at once.
- **M-25** A line always stays on one row, however narrow the screen: a metric label that doesn't fit is cut with "…"
  (user, 2026-12-14).
- **M-8** On a future day, Done can't be ticked.
- **M-9** Plans don't expire: on a past day, plans stay plans, and the user can tick them done later.

Level:
- **M-10** The section lists the target's levels, each with its label and its recovery, and a Custom button. A target
  with no levels shows only Custom and None. *(derived)* They form one row: Custom on the left, then None (M-14), then
  the levels (user, 2026-12-25). When the row doesn't fit, all of it scrolls sideways (user, 2026-12-14).
- **M-21** An entry's level records which of the target's levels it is (its identity) and a copy of its intensity and
  recovery. Editing or deleting that level later doesn't change past entries, their cells or their tails. The modal
  marks the selected level by its identity, so two levels with the same intensity can't both look selected. A custom
  level (M-15) is linked to no level. Likewise, a line keeps its values for a metric that was removed later, stored
  but not shown, until the entry's lines are edited: that writes only the current metrics' values, so a line never holds
  more than 3 (P-27). A metric added later has no value in existing lines: the modal shows an empty box (or an
  unticked checkbox), and stores a value only for an input the user changed: one whose state differs from
  how it opened. *(the meaning of changed is derived)* When the target no longer has the entry's level (it was
  deleted, or the entry was copied from another target, D-2), the modal shows it as Custom, prefilled with its
  intensity and recovery, and saving it unchanged keeps it as it was.
- **M-11** An entry has at most one level, either planned or done (M-32). The selected level's button shows which: a
  dashed line at its edge for planned, as on a planned pill (T-6), and filled for done (user, 2026-12-26). A level that
  has no button of its own (a custom one, or one the target no longer has, M-21) shows on the Custom button in the same
  way (user, 2026-12-14), except level 0 (M-32), which shows on None *(derived)*. Where the quick bar hides that button,
  only assistive technology gets the state (Q-8, M-16). *(derived)* The level has no Done box.
- **M-12** Pressing a level sets it as the entry's level, saves it (with any other edits) and closes the modal. The day
  and the press decide the level's state (user, 2026-12-26):

  | Day | A press sets the level as | A long press sets it as |
  |---|---|---|
  | Past | done | planned |
  | Today | done | planned |
  | Future | planned | planned |

  A level can't be done in the future. It can be planned for the past, for example to prepare an entry there before
  moving or duplicating it to a future day (user, 2026-12-26). *(everything below is derived)* Both presses work on the
  selected level too, so they switch it between done and planned. The lines don't change. While all of the entry's lines
  are logs, the level shows as done, also after a long press (M-32). A level planned earlier stays planned after its day
  passes, like plans in the details; a press then logs it as done. Other edits leave the state that was set as it is,
  for a custom level too. A long press is as long as in the grid (T-14), and moving the finger to scroll the row cancels
  it. Shift+Enter does the same on the keyboard, as in T-19.
- **M-13** *(the Planning / Logging switch is retired: a long press replaces it, M-12)* A short note under the level row
  says that a long press plans the level. Only the modal has it, not the quick bar, and there is none on a future day.
  (user, 2026-12-26) *(everything below is derived)* It shows on past days too, because the long press works there, and
  not while all of the entry's lines are logs, because the level is done then (M-32).
- **M-14** A **None** button removes the entry's level, saves and closes the modal. It is selected while the entry has
  no level, and a tap then only closes the modal. (user, 2026-12-25; it replaces Clear level, the "×") If the entry then
  holds nothing (no lines, no notes), it is deleted. *(derived)* While all of the entry's lines are logs, None means
  "not rated": the cell gets level 0 (M-32) (user, 2026-12-26). None is selected for level 0 too, filled as a done
  level, and a tap also removes the level 0 that Done gave a cell without lines (Q-7). *(derived)*
- **M-15** **Custom** shows inputs for an intensity (0–10) and a recovery (0–14 days) instead of None and the level
  buttons, in the same row. In the quick bar, Q-8 says how they are saved. Tapping Custom again saves them and brings
  the level buttons back, and the modal stays open (user, 2026-12-25). Closing the modal while the inputs show saves
  them too. *(derived)* If the inputs are as they opened, the tap writes nothing and only brings the level buttons
  back. *(derived)* The modal has no button that discards what was typed there (user, 2026-12-25). Each input has an
  arrow on its left and on its right, for −1 and +1 (user, 2026-12-25), without a border (user, 2026-12-26). *(the
  rest of this paragraph is derived)* The arrows stop at the input's limits, an empty input counts as 0, and each
  arrow's name says the number that it changes. One tap on an input opens the on-screen keyboard: no row of buttons
  needs room there, unlike in M-31.

  The change slides: None and the levels move out to and in from the right, the inputs to and from the left, and the
  Custom button doesn't move (user, 2026-12-14). Nothing slides when the device asks for reduced motion. *(derived)* The
  state of a level set here follows M-12: done today and on past days, planned on future ones. A long press on Custom
  while the inputs show saves it as planned, also with unchanged numbers. A custom level with intensity 0 and no
  recovery is level 0 (M-32) when it is done, and no level when it is planned. *(derived)* If one of the two inputs is
  left empty, it is saved as 0 (user, 2026-12-12); with both empty, the stored level stays *(today)*, and the tap on
  Custom brings the level buttons back *(derived)*. None (M-14) is how to remove a level.
- **M-16** Assistive technology announces the selected level and whether it is planned or done, and the level buttons'
  description says how to plan one, in the quick bar too. *(derived from the WCAG 2.2 AA target)*

Buttons:
- **M-17** *(the modal's Delete button is retired: Clear in the quick bar does the same, Q-12)* (user, 2026-12-24)
  Deleting an entry never asks. A prominent toast then summarizes what was deleted (its lines, level and notes), with
  two buttons: **Undo**, which restores the entry, and **×** (Dismiss), which closes the toast. *(the toast's lifetime is
  derived: 10 seconds, or until dismissed; it stays while the mouse is over it or the keyboard focus is in it, and then
  for another 10 seconds)* Ctrl+Z does the same (M-33) (user,
  2026-12-25). *(derived: the toast names the shortcut where it works, except on a touch device or a narrow screen)* If something newer has replaced
  the deletion by then, such as an entry saved in that cell on another device, Undo writes nothing and the toast says so
  (user, 2026-12-12). A deletion removes the entry as it is at that moment, and the toast and Undo use that version. If
  the entry was already deleted elsewhere, it
  writes nothing and there is no toast. *(the last two sentences are derived)*
- **M-18** **Duplicate** and **Move** copy or move the entry to another cell (see Duplicate and Move). They are disabled
  while the modal holds nothing. (user, 2026-12-24; *the last part is derived*) The disabled buttons in the Entry
  modal have no background and keep the weak text colour. (user, 2026-12-27)
- **M-19** *(retired: with M-30 there is nothing to cancel)* Cancel (user, 2026-12-24).
- **M-20** **Done** closes the modal, and so do Escape, a press outside and Back (A-22). At the other end of its row, on
  the left (user, 2026-12-25), a small "Saved" shows once an edit is stored. (user, 2026-12-24) *(everything below is
  derived)* Closing first stores what isn't stored yet (M-30). "Saved" goes away while an edit waits to be stored, and
  assistive technology hears it once per opening.
- **M-24** When the entry changes elsewhere (on another device or in another tab) while the modal is open, the modal
  shows the change, except in a part that the user is editing. The app warns only when the change touches that part.
  (user, 2026-12-24) *(everything below is derived)* A part (M-30) is being edited from its first edit until the modal
  closes. When a different version of it arrives, the modal keeps the user's edit, also one that was stored already, and
  it counts as not stored any more (M-20). The warning comes when that edit is about to be stored: at the next edit of
  the part, or on closing. It covers the lines and the notes, and has three buttons:
  - **Overwrite** stores the edit over the version the warning was about, and then goes on as usual (closes the modal,
    or starts pick mode). If that part changed yet again meanwhile, the app warns again.
  - **Use the newer one** drops the edit, shows the other version, and then goes on as usual too.
  - **Cancel** stores nothing and returns to the modal, with the edit kept. The next edit, or closing, asks again.

  The level never warns: a tap, None (M-14), Mark done (M-23) and the Custom inputs set it whatever it was. It is
  stored first, so Cancel in a warning about the lines or the notes doesn't take it back. In the background the app
  can't ask: the edit stays in the modal, and the warning comes when the user returns. A change from elsewhere that is
  older than what this device stored last is lost (M-26), so the modal doesn't show it.
- **M-26** When two devices change the same cell before they sync, the later edit wins as a whole, and the other is lost
  without a message. Accepted for v1. (user, 2026-12-23)
- **M-22** An entry with no lines, no level and no notes is never stored. An empty cell that stays empty writes nothing,
  and an entry that has become empty is deleted. Lines that hold only values of removed metrics (M-21) still count, so
  such an entry can be deleted even when its cell shows no text. *(derived)*
- **M-32** **The last tick makes the level done.** An entry whose lines are all logs always has a done level: the
  planned one, now done, or, without a level, *level 0*: intensity 0 and no recovery, which means that the effort wasn't
  rated. It doesn't matter how that came about: the last plan was ticked, a log was added to an entry without plans, or
  Done (Q-7). While a plan is open, the level stays as it was, so a partly logged workout looks planned. So does a cell
  that was done only through its lines when a plan is added: it is done again when that plan is ticked or removed. A
  level that the user set as done stays done. A plan never needs a level, a level never needs lines, and setting or
  completing a level never changes the lines. (user, 2026-12-26) *(everything below is derived)* When a planned set was
  skipped, a press on the level (M-12) makes it done and leaves the plan open; removing the last open plan makes it done
  too. The app stores the level as it was set, and works out from the lines that it is done. So when a line is unticked,
  the level is again what it was set to: planned, done or none. No change to the lines ever writes the level. Everything
  that shows or counts a level's state uses the worked-out one: the pill (T-6), the tail (T-7, T-9), the cell's name
  (T-10), the level row (M-11), copies (D-4) and the streak (S-3). Entries from before this rule follow it too.
- **M-23** When the entry's level is planned and isn't one of the target's levels (a custom level, or a level the
  target no longer has, M-21), a **Mark done** button next to it, on today and past days, marks it done and keeps its
  intensity and recovery (user, 2026-12-12). Like a level tap, it saves and closes the modal, and what was typed in
  the Custom inputs is dropped. *(derived)* It sits in the level row, after the Recovery input (user, 2026-12-14). In
  the quick bar, the tick does this instead (Q-8). A long press on Custom does the opposite (M-15). *(derived)*
- **M-27** On a phone the sections are in one column: Notes, Details, Level. On a wide screen each is a card, with
  Details on the left and Notes and Level on the right. (user, 2026-12-24)

## Duplicate and Move
- **D-1** Duplicate and Move put the grid in pick mode, from the modal (M-18), the quick bar (Q-12) or a press function
  (T-20); the next cell clicked is the destination. Pick mode shows a banner ("Pick a day to copy to") with **Cancel**;
  Escape also cancels. The cell under the mouse has a ring in the theme's colour, and an empty one also shows a faded
  preview of the entry as it would be there (user, 2026-12-26; *for the keyboard's focus too: derived*). The entry that is
  copied or moved keeps its colours, while the other cells lose most of theirs. *(derived)* From the modal, this closes the modal, and cancelling brings it back. Leaving the Tracker also
  cancels pick mode. (user, 2026-12-12, for Duplicate; 2026-12-24, for Move) *(everything below is derived)* Then the
  modal doesn't return. Row headers do nothing in pick mode (T-5). The modal first stores its edits (M-30), and pick
  mode starts only once that is done. It shows no toast for them, but Ctrl+Z takes them back (M-33); when the modal returns, the Undo of M-28 still
  goes back to when it first opened.
- **D-2** A copy takes the source's lines, level (with its state) and notes. In another target's row, each value goes
  to the destination's metric with the same label (case-insensitive) and type, where a number and a large number count
  as the same type *(derived)*, and values with no such metric are skipped (user, 2026-12-12). The level is copied as
  recorded (M-21), so the modal may show it as Custom there. *(derived: the modal no longer opens on the copy before
  it is written, D-7)*
- **D-3** If the destination already holds an entry, the app asks before it replaces it.
- **D-4** The copy keeps every state, except on a future day, where logs become plans and a done level becomes
  planned, or goes when it is level 0 (M-32). A copy that loses its lines, because the destination's target has no
  metrics, keeps its level as it showed. *(derived)*
- **D-5** *(retired: M-30 and D-1 replace it)*
- **D-6** When a copy skipped values (D-2), its toast (D-7) also says which (user, 2026-12-12).
- **D-7** Picking a destination writes the copy there at once. A toast with **Undo** follows, which restores the
  destination as it was. A destination that already holds an entry asks first (D-3). (user, 2026-12-24, for the quick
  bar; *derived* for the modal) *(everything below is derived)* D-4's rule for a future day applies. If the
  destination changed again after that, Undo writes nothing and the toast says so (M-17). The copy is of the source as
  it is when it is written. If the source is gone by then, or the copy would hold nothing (M-22) because all its
  values were skipped or its level can't be planned (D-4), nothing is written, the destination stays as it is and the
  toast says so. Picking the source itself, Cancel or Escape ends pick mode without a change, and the source is
  selected, or its modal returns (D-1). After the write, the destination is selected. When Undo then takes the write
  back while the destination is still selected, the destination is deselected (user, 2026-12-24) and the source is
  selected again *(optional: user, 2026-12-24)*. When the source's day is too far away to be drawn, no cell is
  selected. *(derived)*
- **D-8** **Move** works as D-7, and also removes the entry from the source, in the same step. An entry moves only to
  another day of the same target: not to another target's row (user, 2026-12-24). *(everything below is derived)* While
  the user picks, the other rows' cells are dimmed, don't answer the mouse and are disabled, also for assistive technology, and a press on one does
  nothing. So a move never skips values. The banner reads "Pick a day to move to". Undo restores both cells; if something
  newer has replaced either of them, it writes nothing and the toast says so.

## Quick bar
A bar with quick actions for the selected cell.
- **Q-6** Selecting a cell slides the quick bar in from the bottom of the screen, and it leaves when the selection ends.
  On a wide screen it has a maximum width and is centred. It holds nine actions, each an icon with its name, from left
  to right: **Clear**, **Move**, **Duplicate**, **Edit**, **Note** (Q-13), **Level**, **Log/Plan** (Q-9), **Done** and
  **Close** (Q-14) (user, 2026-12-26, for Done's place). On a phone, Clear, Move and Duplicate are in a second view of the bar, which a **More** button at
  the left end opens. (user, 2026-12-24; *the name More is derived*) *(everything below is derived)* On a wide screen
  all nine are in one row, without More. The second view has a back button on the left, as Level has (Q-8), and Clear
  brings the quick actions back. More is disabled on an empty cell, where none of the three can be used (Q-12). A row
  that doesn't fit scrolls sideways. Clear, Done, Note, Level and Log/Plan leave the cell selected.
- **Q-7** **Done** completes what the cell holds: it ticks all lines, and so makes the level done (M-32). It is disabled
  and grey on a future day (M-8, M-12). A toast with **Undo** follows, as after Clear (M-17). (user, 2026-12-24) Without
  lines it makes a planned level done, and an empty cell gets level 0 (user, 2026-12-26). *(everything below is derived)*
  So does a cell with only a note. It is disabled when there is nothing left to set: every line is ticked and the level
  is done. When it ticks lines, it leaves the level as it was set, so that unticking one brings a planned level back.
  Level 0 opens the level row on the buttons and not on Custom's inputs, so that a real level is one tap away.
- **Q-8** **Level** replaces the bar's content with the modal's level row (M-10, M-11, M-14, M-15). A press and a long
  press set a level's state as in M-12, but the modal's note about it (M-13) isn't here (user, 2026-12-26). Setting one
  saves it and brings the quick actions back. (user, 2026-12-24) *(derived)* Lines and notes stay as they are, and a
  back button on the left, before Custom, returns without a change. None without a level does the same.

  Custom's inputs take the whole row: the back button at the left end, a tick at the right end, and the inputs centred
  between them, with a fixed gap. The Custom button is hidden meanwhile. The tick saves the inputs and brings the quick
  actions back. (user, 2026-12-26) *(everything below is derived)* It does so also when there is nothing to save. A
  planned level becomes done with it, on today and past days, so there is no Mark done button (M-23), and a long press
  on the tick saves the level as planned. Two emptied inputs leave the stored level as it is (M-15). Enter in an input
  does the same as the tick. The back button returns to the level buttons and drops what was typed, and a second press
  on it returns to the quick actions.
- **Q-9** **Log/Plan** replaces the bar's content with one new line, as in the modal's Details (M-4), with "×" on the
  far left and a tick on the far right. The tick adds the line to the entry and saves it; × discards it. Both bring the
  quick actions back. Today, Done starts unticked. (user, 2026-12-24) The inputs are centred between the two buttons
  (user, 2026-12-26). *(everything below is derived)* On a wide bar they stay together in the middle. It starts ticked on a
  past day, and is unticked and disabled on a future one (M-8). The metrics start at their default values. The
  button is disabled for a target without metrics and for an entry that already has 20 lines (M-4). It reads "Log" on a
  past day, "Plan" on a future one and "Log/Plan" today.
- **Q-10** Escape first brings the quick actions back, and then ends the selection. The bar stays above a phone's
  on-screen keyboard. *(derived)*
- **Q-11** A quick action changes the entry as it is at that moment, also when it changed elsewhere since the cell was
  selected, so it never warns as in M-24. Undo follows M-17: if something newer has replaced the change, it writes
  nothing and the toast says so. *(derived)*
- **Q-12** **Clear** removes the whole entry, with a toast and **Undo** (M-17). **Move** and **Duplicate** start pick
  mode (D-7, D-8). **Edit** opens the Entry modal. (the actions: user, 2026-12-24) Clear, Move and Duplicate are
  disabled on an empty cell. *(what Clear removes and when they are disabled is derived)*
- **Q-13** **Note**, in the quick bar (Q-6) or as a press function (T-20), replaces the bar's content with a text box
  that holds the entry's note, with "×" on the far left and a tick on the far right, as in Q-9 (user, 2026-12-24;
  *the tick is derived from Q-9*).
  *(everything below is derived)* The tick saves the note, also an emptied one (M-22), and × discards the change. Both bring
  the quick actions back. The box shows several lines, up to 1000 characters (M-3). If the note changed elsewhere since
  the box opened, the tick warns before overwriting it, because a note can be long: this is the exception to Q-11. The warning
  has M-24's Overwrite and Cancel.
- **Q-14** **Close**, at the right end of the bar, deselects the cell, and so the bar leaves (user, 2026-12-24; *the
  name is derived*). It is there so that the finger can stay at the bar after a quick action (user, 2026-12-24).
  *(everything below is derived)* So every action that leaves a cell selected ends with the quick actions, and Close in
  the same place: also Clear in the second view, a level that was set, and the tick or "×" in a new line or the note. After a
  Duplicate or Move, the bar returns for the destination. Close never scrolls out of sight when the row doesn't fit. A
  double tap on the tick, which is in the same place, doesn't also press Close. A double tap on Close, Move or Duplicate
  presses nothing that was under the bar. Close changes nothing in the entry, and works on an empty cell too. The focus
  goes to the cell.

## Quick level mode *(retired)*
Replaced by the quick bar (Q-8) and Cycle level (T-21) (user, 2026-12-24). It was a Tracker mode in
which a click on a cell set its level.
- **Q-1** to **Q-5** *(retired)*

## Open questions
- None for v1.
- Settled elsewhere: switching protocols keeps every entry, and each protocol's targets have their own history
  ([P-5](protocols.md), P-13); deleting a target: P-21; editing metrics or levels: M-21.
