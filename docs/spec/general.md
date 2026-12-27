# General

## Purpose
An app for tracking and planning workouts at whatever level of detail the user wants. Later, also a tool for personal
trainers to manage their clients' protocols remotely and review their results.

| ID | Goal | When |
|---|---|---|
| G-1 | Log entries quickly, during or after a workout. | v1 |
| G-2 | Track recovery: an entry's level marks the recovery days it requires, so the user doesn't train that target again too soon. | v1 |
| G-3 | Plan workouts quickly, for example by duplicating an entry to other days. | v1 |
| G-4 | Customize protocols in every aspect. | v1 |
| G-5 | Browse and import protocols that other users published in the public library. | v1 |
| G-6 | Share protocols: publish to the library (v1), or send one to a specific person (later). | v1, later |
| G-7 | Statistics: basic statistics (v1), deeper analytics later ([statistics.md](statistics.md)). | v1, later |
| G-8 | Trainers manage and supervise their clients' protocols and review their results. | later |

## Concepts
The spec, the UI and the code use the terms below. The last column gives the code's names (M4a aligned them with the
spec; before it, the code said program, field, param and log entry).

| Term | Meaning | In the code |
|---|---|---|
| Protocol | A named collection of targets. A user can keep several; one is current, and the tracker shows its targets. | `ProtocolData`, `SavedProtocol` |
| Starter protocol | The built-in protocol (id `standard`) that the app saves on first start ([P-8](protocols.md)). | `starter-protocol.ts` |
| Target | One item of a protocol, and of that protocol only ([P-5](protocols.md)), shown as one tracker row. It can stand for a body part (arms), a muscle group (chest, core), a type of activity (cardio, yoga) or a specific exercise (squats). It has a name, an optional description, an icon, metrics and levels. | `Target`, `targetId` |
| Hidden target | A target kept in its protocol but not shown in the tracker, and restorable ([P-22](protocols.md)). | `hidden` |
| Archived target | A target removed from its protocol whose entries are kept ([P-21](protocols.md)). | `archivedTarget` |
| Sources | The protocols a protocol was imported from, with their authors; not editable ([P-14](protocols.md)). | `sources` |
| Metric | A measurable detail of a target, such as sets, reps, weight, duration or distance: a number or a checkbox, with a default value. | `Metric`, `metrics` |
| Level | One of a target's intensity options: a label, an intensity, and the days of recovery it requires. | `levels` (`intensity`, `recovery`) |
| Tracker | The main page: a grid of the current protocol's targets (rows) along the timeline. | `tracker` |
| Timeline | The tracker's horizontal axis, one column per day, and the column headers that name the days. | none |
| Sidebar | The tracker's column of row headers: the targets' icons and names ([T-4](tracker.md)). | `Side` |
| Pill | The coloured box inside a tracker cell, which shows the entry ([T-13](tracker.md)). | none yet |
| Quick bar | The bar at the bottom of the tracker with quick actions for the selected cell ([Q-6](tracker.md)). | none yet |
| Entry | What one tracker cell holds: one target on one day. It has details, a level and notes, each optional. | `EntryData`, `entries` |
| Details | An entry's lines. | `details` |
| Line | One line of an entry's details: a value for each of the target's metrics (one can be missing, [M-4](tracker.md)), and a Done box. A *log* when Done is ticked; a *plan* otherwise. | `Line` (`values`, `done`) |
| Planned / done level | An entry's level is either planned (intended) or done (performed). It is also done when all of the entry's lines are logs ([M-32](tracker.md)). | `EntryLevel` (`done`) |
| Level 0 | A done level with intensity 0 and no recovery: the effort wasn't rated. An entry whose lines are all logs has it when no level is set ([M-32](tracker.md)). | `UNRATED` |
| Recovery tail | The shading after a level, across the days of recovery it requires. | `recoveryTailDays`, `getRecoveryLevel` |
| Library | The public collection of published protocols ([P-9](protocols.md)). | `library`, `PublicProtocol` |
| Target library | The ready-made targets that come with the app, by category ([P-39](protocols.md)). Not the Library, which holds protocols. | `target-library.ts` |
| Theme | A named set of colours the user picks: Sky, Mint or Ember ([A-10](#app-wide)). | `theme` |
| Mode | Whether the app shows light or dark colours: System, Light or Dark ([A-11](#app-wide)). Not guest mode, nor Duplicate's pick mode. | `colorMode` |
| Skin | A look that needs its own stylesheet. A theme is a set of values within a skin. v1 has two skins, Classic and Vivid, for the tracker's grid only ([A-24](#app-wide)). | `trackerSkin` |
| Wide screen | A window at least 700 px wide, where some pages use more columns *(derived)*. Anything narrower is laid out as on a phone. | none yet |
| Icon style | How the target icons are drawn: Silhouette, Contour or Anatomic ([A-32](#app-wide)). Not their body, Male or Female ([A-26](#app-wide)). | `iconStyle` |
| Device settings | Theme, mode, tracker skin, icon style, target icons, tracker scale, cell height, what the presses on a cell do (A-21), whether the tracker's sidebar is expanded (T-4) and whether the "Saved" toast shows (A-36): saved on the device, not in the account ([A-13](#app-wide)). | `appearance` |
| Guest mode | Using the app without an account; the data stays on the device. Its button reads "Continue as guest". | `mode: "guest"`, `isGuest` |

## Lines and level
An entry records two things: its **details** and its **level**. Each has its own section below. They were independent
until 2026-12-26; now one rule connects them, in one direction (user, 2026-12-26):
- **The last tick makes the level done** ([M-32](tracker.md)): the planned level, or level 0 (not rated) if there is
  none. While a plan is open, the level is as the user set it.
- A level never changes a line, whether it is planned or done.
- A cell can hold open plans and no level, a level and no lines, or both. Tracking only levels, for their recovery, is a use
  of its own.

### Details
- **Records** what was done or is planned, in the target's metrics (sets, reps, kg…).
- **Made of** lines, each a log (Done ticked) or a plan.
- **Shown as** text in the cell; logs and plans in different font styles ([T-8](tracker.md)).
- **Statistics:** volume and highest values from logs, and plans completed from all lines ([S-4 to
  S-6](statistics.md)). A log also counts for the streak (S-3).
- **Requirements:** M-4 to M-9, M-25 and M-31, and M-21 for metrics added or removed later ([tracker.md](tracker.md));
  metrics: P-27.

### Level
- **Records** how hard it was, and so how much recovery it needs.
- **Made of** at most one level, planned or done (M-11).
- **Shown as** the cell's style (colour, elevation…) and the recovery tail after it ([T-6, T-7,
  T-9](tracker.md)).
- **Statistics:** the streak, from done levels and their recovery days ([S-3](statistics.md)).
- **Requirements:** M-10 to M-16, M-21, M-23 and M-32, and from the Tracker Q-7, Q-8, T-20 and T-21
  ([tracker.md](tracker.md)); levels: P-28.

## Naming
Decided by the user on 2026-12-05.
- Words to avoid, and why:
  - "exercise" for a cell: in everyday use, a target such as squats is an exercise;
  - "field": it collides with form fields;
  - "focus": it collides with keyboard focus;
  - "row" for a line in a cell: rows are the tracker's targets;
  - "params" for a line's values: metrics are definitions, and a line holds values;
  - "rest", "program", "catalog", and "offline", "incognito" or "local" for guest mode.
- Duplicate's chosen cell is its *destination*, since "target" names a protocol item.
- In code, `event.target` is unrelated; domain code uses `Target`, `targetId` and `targets`.
- "Protocool" is the app's name ([ADR 0037](../decisions/0037-rename-to-protocool.md)), not a misspelling of
  "protocol", the domain term. Never change one into the other. (Decided 2026-12-22.)

## App-wide
Navigation, fallbacks and accessibility that no single area owns. Signing in and accounts stay out of scope (the
[README](README.md) lists the exceptions).
- **A-1** Until the user chooses guest mode or signs in, every URL shows the start page. *(today)* The pages of
  the links in emails (A-37, A-38) and the privacy policy (A-39) work before that. *(derived)*
- **A-2** An unknown URL shows a not-found view with a link home. So does a protocol URL whose id isn't saved, and a
  protocol list that doesn't exist. *(today)*
- **A-3** Each saved protocol's editor has its own URL, `/protocols/<id>/edit`. The 2020 app's `/edit-program` URL
  leads to the Private list (P-1). *(today)*
- **A-4** An unexpected error shows a message with **Try again** instead of a blank page. Going to another page clears
  it. *(today)*
- **A-5** When the saved settings name no saved protocol (none is set, or it was deleted without P-7 choosing the next
  one, for example on another device), the current protocol is the starter protocol if it is saved, and otherwise the
  first saved protocol by name. With no protocol saved there is no current one until the starter is saved again (P-8).
  *(today)*
- **A-6** In guest mode, the user's data stays on the device: it survives a reload, and no sync request is made.
  *(today)* Guest mode also holds at the next start when the browser still has an account's session: the data goes to an
  account only when the user logs in or signs up. *(derived)*
- **A-7** A scrollable area, such as the tracker's grid or a preview's details, can be reached with the keyboard and
  has a name. *(derived from the WCAG 2.2 AA target)*
- **A-8** While a dialog is open, the page behind it is inert: Tab and the pointer can't reach it (user, 2026-12-12).
  Escape, a press outside the dialog and Back (A-22) close it; when that would lose unsaved edits, the app asks first
  (A-23). The Entry modal stores them instead (M-30). (user, 2026-12-24, for the Entry modal and the target editor;
  *Escape and a press outside are derived for the other dialogs*) A confirmation, such as M-24's warning, closes as with
  its Cancel. *(derived)*
- **A-9** In guest mode the account page offers **Leave guest mode**. After a confirmation that says what will be lost
  and how to keep it, everything on the device is deleted and the start page returns. If the device also holds an
  account's data, the confirmation says so and counts the unsent changes. (user, 2026-12-13) The device settings
  (A-13) are the exception: they stay. A session that the browser still has ends first, so that it doesn't open the
  account at the next start. When ending it fails or takes over 3 seconds, nothing is deleted and the page says so.
  When the app can't find out within 3 seconds whether there is a session, for example without a network, leaving still
  works, but a session that goes on opens the account at the next start. *(the last three sentences are derived)*
- **A-10** The **Settings** page offers three themes: **Sky** (blue, the default), **Mint** (close to the colours before
  M4b) and **Ember** (warm). A theme sets a plain background colour, an accent colour, a done colour and a planned
  colour (T-6), each with a value for light and one for dark. There is no free colour picker. (user, 2026-12-14) For the
  Vivid skin (A-24) it also sets its own done and planned colours. *(derived)*
- **A-11** Settings offers the mode as an explicit choice of **System**, **Light** or **Dark**. System is the default and
  follows the device, also when the device changes while the app is open. (user, 2026-12-13; *the last part is derived*)
- **A-12** *(retired)* The cell size setting. Replaced by A-19 and A-20 (user, 2026-12-24).
- **A-13** Theme, mode, tracker skin, icon style (A-32), target icons (A-26), tracker scale, cell height, the presses
  (A-21) and the "Saved" message (A-36) apply at once, without a Save button, and are saved on the device. They survive
  a reload, signing out and Leave
  guest mode (A-9), and they don't sync (user, 2026-12-14). The first paint already uses them: the wrong colours never flash.
  *(applying at once is derived)* The same goes for the state of the tracker's target column ([T-4](tracker.md)), which
  is switched on the tracker itself (user, 2026-12-22).
- **A-14** In every theme and mode, text meets the WCAG 2.2 AA contrast (4.5:1, or 3:1 for large text),
  and so do the parts of controls needed to recognize them, and a planned pill's dashed border ([T-6](tracker.md))
  against its fill (3:1). *(derived from the WCAG 2.2 AA target)* The deprecated Classic skin (A-24) is
  an exception.
- **A-15** The Settings page is at `/settings`. The old `/options` URL leads there. (user, 2026-12-14) It has three
  sections, whose titles stand out from those of the single settings: **Appearance**, **Tracker presses** for A-21
  (user, 2026-12-24) and **Messages** for A-36. *(the names are derived)* Within Appearance the order is **Target icons**
  (Male, Female), **Icon style**, **Tracker scale**, **Cell height**, **Theme**, **Mode**, and **Tracker skin**.
  (user, 2026-12-27)
- **A-16** The app can be installed. After the first visit it opens and works without a network, on every page, with the
  data on the device. Only the library, publishing and accounts need the network. *(derived from PRODUCT.md and [ADR
  0026](../decisions/0026-pwa-vite-plugin-pwa.md))* When the server doesn't answer within 3 seconds, the app opens with
  the data on the device and, except in guest mode, goes on asking who is signed in. *(derived)*
- **A-17** When a new version is ready, the app says so and offers **Reload** and **Later**. No tab reloads until the user
  accepts in that tab, so no edit is lost, and a tab still on the old version keeps working, pages it hasn't opened yet
  included. Later hides the offer in that tab until the next load, or until another tab accepts or a still newer version
  is ready. The app also looks for a new version when the user comes back to it, when a sync fails and when the server
  refuses changes. *(derived from ADR 0026)*
- **A-18** In guest mode, the Account page says that the data is only on this device, that some browsers delete a site's
  data when it isn't used for a while, and that an account keeps a copy. Where the browser lets the app offer it, there
  is an **Install** button too, also for a signed-in user. When the device also holds an account's data (A-9), the page
  says so, and that logging in to that account keeps a copy. On an iPhone or iPad the page doesn't suggest installing to
  a guest: the installed app has its own storage there and would open without the guest's data. *(derived)*
- **A-19** Settings has a slider for the **tracker scale**. It scales everything in the tracker's grid: the cells and
  their content, the timeline and the sidebar. It is meant mainly for accessibility. At 100%, the default, a column is
  90 px wide in the Classic skin ([T-23](tracker.md) has the widths in Vivid), a single value in the code. Everyone
  starts at 100%, whatever cell size they had. (user, 2026-12-24) The range is 70% to 150% in steps of 10. *(derived)*
- **A-20** Settings has a slider for **Cell height**, the number of lines a cell has room for ([T-8](tracker.md)).
  Like Tracker scale, it shows its current value next to its label. It runs from 1 to 3 in steps of 1 and shows
  and announces "1 line", "2 lines" or "3 lines". (user, 2026-12-27) The default is 1 (user, 2026-12-24).
- **A-21** Settings offers what three presses on a tracker cell do: a press on the selected cell, a long press on a cell
  that isn't selected and a long press on the selected cell. The choices and defaults are in [T-19](tracker.md). (user,
  2026-12-24) They are device settings (A-13), because a phone and a computer can need different ones. *(derived)*
- **A-22** While a dialog is open, the browser's Back, which includes Android's Back button and gesture, closes only
  that dialog, and the user stays on the page (user, 2026-12-24). *(everything below is derived)* With one dialog over
  another, Back closes the top one. The next Back, with no dialog open, navigates as usual. While a save that closes the
  dialog is running, Back does nothing, like the other ways to close: the dialog closes when the save is done, or stays
  with its edits when the save fails. A save closes only the dialog that it belongs to. While a dialog is open, Forward
  does nothing, and it never reopens a dialog that was closed. The app doesn't ask on a reload, when the tab is closed
  or on a longer jump in the history: the target editor's unsaved edits are then lost, and the Entry modal stores what
  it can (M-30). Pick mode (D-1) isn't a dialog, so Back there leaves the Tracker as usual.
- **A-23** Closing the target editor (P-24) with unsaved edits, by Escape, a press outside or Back, asks first, with
  three choices (user, 2026-12-24):

  | Choice | What it does |
  |---|---|
  | Save | the same as the dialog's own Save, and then closes it |
  | Discard | closes the dialog without saving |
  | Keep editing | returns to the dialog, with the edits kept |

  Without unsaved edits it closes at once. The dialog's Cancel never asks: it discards the edits (user, 2026-12-24).
  *(everything below is derived)* There are unsaved edits when the dialog's values differ from those it opened with,
  so an edit that was taken back doesn't count, and neither does moving between tabs. An added target that is still
  blank (P-17) doesn't either. Keep editing has the focus first, and Escape, a press outside and Back do the same as it.
  Save closes the question first. When it can't finish, because a value isn't valid or the write fails, the editor stays
  open with its edits and shows why.
- **A-24** Settings offers two skins for the tracker's grid: **Vivid**, the default, and **Classic**, the look before
  M6a3. A skin changes only how the grid looks: both show the same entries and work in the same way, in every theme and
  mode, except that Vivid adds a month title and a Today button. [T-6](tracker.md), [T-7](tracker.md) and
  [T-23](tracker.md) say how they differ. (user, 2026-12-24; *the names are derived*) Classic is
  deprecated: it stays for now, but nothing is done or tested for it. A change to the tracker is made for Vivid, and what
  that does to Classic doesn't matter as long as the page works (user, 2026-12-27).
  Skins for the rest of the app are *(later: v2, [#376](https://github.com/Sebsterio/protocool/issues/376))*. When the
  default of a device setting (A-13) changes, a device that has saved any setting keeps all the values stored with it,
  also those that the user never chose. *(derived)*
- **A-25** The titles of pages, dialogs and their sections are bold. *(derived: the user leaned towards it and left the
  choice to Claude, 2026-12-24)*
- **A-26** Settings offers the **target icons** as a choice of **Male** or **Female**. It changes the icons of all targets
  together, wherever they show, and the saved protocols stay as they are. In Contour and Anatomic, drawings of
  people reflect the selected body. Equipment and symbols without a person look the same in both. It is
  a device setting (A-13), and Male is the default. *(derived)*
- **A-27** A device holds one account's data at a time. Logging in to another account, or creating one, while the device
  holds an account's data always asks first, also when nothing is unsent, because this may be the last copy
  ([#348](https://github.com/Sebsterio/protocool/issues/348)). The question says that all entries and protocols on the
  device go, including what was changed there as a guest, how many changes are unsent and how to keep them: by logging
  in to that account. Cancel deletes nothing and doesn't sign in; an account that was just created stays, and the app
  says that it isn't used on this device. The same question comes at the start, when the server answers in time and the
  browser's session is another account's, except in guest mode (A-6). A guest's own data joins the account without a
  question. *(derived)* When the account already holds data, a protocol that both have, such as the starter protocol,
  stays as the account has it, and the guest's becomes a protocol of its own if they changed it (user, 2026-12-25). It
  gets " (guest)" after its name when both have the same name. The guest's entries join the account's target when it means
  the same there; otherwise they stay with the guest's protocol. Nothing that one side deleted disappears from the other.
  When both chose the current protocol, the account's choice wins if the guest's was a protocol that the account deleted,
  or one that both have and that stays as the account has it. *(the last four sentences are derived; the rules are in
  [ADR 0020](../decisions/0020-sync-per-record.md))*
- **A-28** Every page has its own title, which the browser shows on the tab and in the history, and which a screen reader
  says: "Statistics · Protocool". An editor's says what it edits. *(derived from the WCAG 2.2 AA target)*
- **A-29** The Account page offers a signed-in user **Change password** and **Log out other devices**. A new password
  needs the old one, and logs the user out on every other device too. Those devices keep their copy of the data, as after
  an expired session. *(derived)*
- **A-30** Logging in, creating an account and Continue as guest on the Account page lead to the Tracker (user,
  2026-12-25). *(everything below is derived)* It happens as soon as there is a user, without waiting for the first
  sync, and Back from the Tracker doesn't return to the Account page. The start page at another page's address (A-1),
  such as a link to the Public list, opens that page instead. A user who has closed the form or gone to another page by
  the time the server answers stays where they are, and so does one who cancels A-27's question.
- **A-31** The app shows its version, such as 0.9.14, immediately beneath the logo, tiny and greyer than the logo, and at
  the bottom of Settings too, because narrow screens have no logo (user, 2026-12-25). How it is counted is in
  [ADR 0010](../decisions/0010-cicd-previews-no-staging.md).
- **A-32** Settings offers the **icon style** of the target icons: **Contour**, line illustrations, **Silhouette**,
  the default, two-tone figures, or **Anatomic**, shaded anatomical drawings that highlight the worked muscles.
  The options appear in that order. (user, 2026-12-27) All three cover every target in the library for both bodies. **Minimal** (simple stick figures)
  stays disabled until it exists. (user, 2026-12-26; *the
  name Silhouette is provisional*) A target whose icon the chosen style lacks shows a question mark, in every place and
  for every missing icon alike; its stored icon doesn't change. It is a device setting (A-13). The start doesn't wait
  for icons that it doesn't show, and one placeholder, the same for every icon, keeps an icon's place until it has loaded
  (user, 2026-12-26). The start loads the starter protocol's icons; the others follow as soon as one is needed, or
  else right after the start, for use offline (A-16) and in a tab on an old version (A-17). The app also loads Contour's
  starter icons for both bodies after startup. If Silhouette or Anatomic can't load its starter icons, Contour stands
  in for that style. If Contour itself or the remaining icons can't load, the unavailable drawings show question marks.
  A later successful load restores the chosen icons. *(derived)*
- **A-33** The text of a button can't be selected (user, 2026-12-26). Nor can the labels of inputs, the words beside a
  switch, the navigation and the tracker's grid. Everything the user may want to copy stays selectable: what is in a
  text box, names and descriptions on pages, statistics, messages and the app's version. *(derived)*
- **A-34** Enter in a text box of the Entry modal, the target editor or the quick bar's new line (Q-9) goes to the next
  field. After the last text box that is a checkbox or a button, and a phone's keyboard closes (user, 2026-12-26).
  *(everything below is derived)* It is the line's Done box, or, with nothing left to fill in, the button that finishes:
  Done in the modal, Save in the editor, the tick in the quick bar. It only gets the focus, and isn't pressed, also when
  Enter is held down. In the quick bar this is only for the on-screen keyboard: a physical one's Enter saves the line. In
  a text box of several lines, Enter starts a new line.
- **A-35** At the bottom of Settings, under a horizontal line of half the width, a button puts all device settings (A-13)
  back to their defaults, the state of the tracker's target column (T-4) included. Entries, protocols and the account
  stay as they are. It asks for confirmation first. (user, 2026-12-26) *(everything below is derived)* It applies at
  once, like any change of a setting. Afterwards the device counts as one that never saved a setting, so a later change
  of a default (A-24) applies to it.
- **A-36** Settings has a switch for the "Saved" toast ([M-28](tracker.md)), which is on by default. The toast's own
  **Don't show again** turns it off. (user, 2026-12-26) It has no effect on any other message. It is a device setting
  (A-13). *(derived)*
- **A-37** A new account gets an email with a link that confirms its address. The account works without it. Only a
  confirmed address may receive a password reset link (user, 2026-12-26). *(everything below is derived)* While the
  address isn't confirmed, the Account page says so and can send the email again. The link works for 24 hours, on any
  device, and only while logged in to that account: whoever gets the email for a mistyped address can't confirm it, and so
  can't take over the account.
- **A-38** The log in form offers **Forgot your password?**, which sends a link to set a new password. The answer, and
  the time it takes, are the same for every address, so it doesn't tell which ones have an account. The link works once,
  for 1 hour, also on a device that never used the app. The new password logs the user out on all devices, which keep
  their copy of the data, as after an expired session. *(derived)*
- **A-39** The privacy policy has its own page, `/privacy`, which opens without an account and before the start page's
  choice. The Account page links to it, also under the form for a new account, and so does Settings. It says what the
  service does today, so a change to what is stored, to how long, or to a provider changes the policy too. *(derived)*
- **A-40** On the Tracker, a device without entries shows a welcome toast until **Dismiss** or the first
  entry ends it for good. There is no timer. Store this locally with the data in meta, outside device
  settings and sync. Reset settings leaves it ended. A new guest after Leave guest mode sees it again.
  On sign-in, wait for the first sync to finish before showing it. Give way to Undo and never cover a quick
  bar or dialog. Use a separate component styled like the existing toast, announce it once without taking
  focus, and make Settings and Protocols router links. Following them leaves the welcome on return
  (user, 2026-12-27).

  **Welcome to Protocool!**
  Go to **Settings** to choose male or female icons and customize your experience.
  Go to **Protocols** to customize your training or download new ones.

  Hide it while a cell is selected or a transfer is in progress. Announce it once per Tracker visit,
  even when the quick bar opens and closes. *(derived)*
- **A-41** The navigation order is **Tracker**, **Protocols**, **Statistics**, **Settings**, **Account**.
  (user, 2026-12-27)
- **A-42** The app's message bar defaults to red and uses the alert role for errors, warnings and session messages.
  It uses a neutral colour in every theme and mode and announces politely with the status role for these successes:
  confirming an email address, sending a confirmation email, accepting a password reset request, changing a password,
  setting a new password from the reset link, and logging out other devices. (user, 2026-12-27)
