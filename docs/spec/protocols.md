# Protocols

The Protocols page (the Private and Public lists), the protocol editor, the target editor, the public library and
publishing. Everything here works in guest mode except publishing (P-31).

## Protocols page
- **P-1** Two buttons switch between the Private list (the user's saved protocols) and the Public list (the library).
  The active list's button is marked as pressed. *(derived)* The page opens on the Private list. *(today)*
- **P-2** The Private list shows the saved protocols: the current one first, then the rest by name, A to Z. *(today;
  the 2024 app ordered them by recency)*
- **P-3** Each protocol shows Activate, Edit, Duplicate and Delete or Reset (P-7, P-42, user, 2026-12-27). The current
  protocol is highlighted, and its Activate is disabled *(today)* and reads "Active" (user, 2026-12-24).
- **P-4** Activate makes the protocol current, and the tracker then shows its targets (T-4).
- **P-5** Duplicate saves a copy named "<name> (copy)", which doesn't become current. Every target in the copy gets a
  new id, so the copy starts with no history: each protocol's targets are its own, even when they are identical (user,
  2026-12-12; [ADR 0033](../decisions/0033-targets-per-protocol.md)). The copy inherits the sources (P-14).
- **P-6** Except for the starter (P-42, user, 2026-12-27), Delete asks for confirmation, with three choices:

  | Choice | Protocol | Entries of its targets |
  |---|---|---|
  | Cancel | kept | unchanged |
  | Delete protocol, keep data | deleted; its targets are archived (P-21) | kept, in statistics |
  | Delete protocol and data | deleted | deleted, as far as this device knows them (P-35) |

- **P-7** Deleting the current protocol makes the first remaining protocol (by name) current. When none is left, the
  starter protocol (P-8) is saved again and made current. When the only saved protocol isn't the starter, Delete reads
  "Reset". The starter always has its own enabled Reset (P-42, user, 2026-12-27). For the only saved non-starter,
  Reset has its own dialog, "Reset <name>?", which says that the starter protocol replaces it (user, 2026-12-12). It offers P-6's choices. *(derived)* Deleting a protocol
  that isn't current leaves the current one as it is. *(today)*
- **P-37** The lists show one card per protocol: in one column on a phone, and in two on a wide screen. (user, 2026-12-24)
- **P-40** Under the title of a Private card, show the description's first line as typed, with an ellipsis
  if it overflows. Empty descriptions and Public cards show nothing. Only when another line or more text at
  the rendered width is hidden, including after resizing, offer a button to expand and collapse the whole
  description, without a height limit or disturbing neighbouring cards. Its name includes the protocol's
  name and it exposes `aria-expanded` (user, 2026-12-27). The labels are **Show more** and **Show less**. *(derived)*
- **P-41** The expanded card and the library preview share one renderer. Consecutive lines beginning with
  `- ` form a bulleted list and those beginning with digits, a full stop and a space form a numbered list.
  Use real `ul`, `ol` and `li` elements. Keep each number as typed, even across intervening bullets or text.
  Markers start at the text margin, with space for two digits. Wrapped lines align with the item text.
  Use the spacing tokens for about half a line around lists and a smaller gap between items. A blank line
  gives one paragraph gap instead of adding to list spacing. No space above the first or below the last block.
  Keep other line breaks. One level only, no other formatting. Treat even HTML as plain text. The editor
  and storage keep plain text (user, 2026-12-27). Adjacent blank lines share a gap. *(derived)*

## Starter protocol
- **P-8** On first start, and after local data is cleared, the app saves the starter protocol (id `standard`) and makes
  it current. *(today; its name, "Standard protocol": derived)* It works at home or in a gym, and shows several
  categories of the target library (P-39). Its targets follow a day: steps first, then a morning and an evening workout,
  and the cool-down. (user, 2026-12-26) *(the default values, the recovery days and separate Biceps and Triceps are
  derived)*

  | Target | Metrics and their defaults | Recovery days of Light, Medium and Hard |
  |---|---|---|
  | Walking | steps 5000 (a large number), mins 45 | 0, 0, 0 |
  | Mobility | mins 15 | 0, 0, 0 |
  | Balance | mins 15 | 0, 0, 0 |
  | Cardio | mins 30, km 3 | 0, 0, 1 |
  | Chest, Back, Shoulders | sets 3, reps 10, kg 20 | 0, 1, 2 |
  | Biceps, Triceps | sets 3, reps 10, kg 10 | 0, 1, 2 |
  | Core | sets 3, reps 10 | 0, 1, 2 |
  | Glutes, Quads, Hamstrings, Calves | sets 3, reps 10, kg 20 | 0, 1, 2 |
  | Stretching | mins 15 | 0, 0, 0 |

  Every target has the levels Light, Medium and Hard, with intensity 1 to 3. At cell height 1 (A-20), in the Vivid
  skin, the targets don't all fit on a phone's screen, so that the Tracker scrolls vertically (user, 2026-12-26; *measured
  on screens up to 440 x 956 and 412 x 1004; Classic's rows are lower, so there only small phones scroll*). There is one starter: other
  ready-made protocols go into the public library (user, 2026-12-26).

  New starters explain the Tracker in five steps, then describe the routine and invite the user to adapt
  it or browse the library. Keep the line breaks in the editor and previews (P-41). Never migrate an existing
  copy to change its description (user, 2026-12-27). Each target's description names what to do. *(derived)*

- **P-42** The Private card for `standard` always shows enabled **Reset** instead of Delete, even with other
  protocols saved. Ask “Reset <name>?” with “This brings back the latest version of the starter protocol.
  Your changes to it are lost. Your entries are kept.” Offer **Cancel** (change nothing) and **Reset protocol**.
  Restore the running app's starter, including name, description, targets in order, visibility, levels and
  metrics. Keep every entry, matching history by target id and archiving removed targets (P-21). Leave the
  current protocol unchanged. Commit in one transaction as a user edit that syncs over the older copy,
  without the default stamp (user, 2026-12-27).

## Public library
- **P-9** The Public list shows published protocols, newest first, 20 at a time. Each shows its name, its author and a
  View button. **More** loads the next 20, and hides when none are left. *(derived)*
- **P-10** Protocols the user has already saved are greyed out. *(today)*
- **P-11** Browsing and saving need the network, not an account. An empty library shows an empty list; a failed load
  shows an error. *(today)* When nothing could be loaded, **Try again** loads the list again. *(derived)*
- **P-12** View opens a preview: the name, "By <author>, published <date>" (and "updated <date>", P-36), the description, the sources (P-14) and the
  targets. Its buttons are Back, Save (it reads "Saved" once saved), and Activate, which saves if needed, makes the
  protocol current and goes to the Private list. The name, the author and the date show at once, and the rest once it has
  loaded; Save and Activate wait for it, except that a saved
  protocol can be activated at once. When it can't be loaded, an alert says why, and **Try again** loads it again.
  *(the loading is derived)* *(today; showing the sources is P-14's)*
- **P-13** Save imports the protocol as an ordinary private protocol, edited in place like any other. It keeps the
  published copy's id, so saving it again adds nothing. *(today; the 2024 app made a "(custom)" copy on the first edit,
  only to avoid changing another user's protocol, which the immutable library copies now prevent)* Every target gets a
  new id, so the import shares no history with another protocol (P-5; user, 2026-12-12). The new ids are derived from
  the published copy, so importing the same copy gives the same ids on every device, and their entries merge when they
  sync (user, 2026-12-12; [ADR 0033](../decisions/0033-targets-per-protocol.md)). Saving one's own published protocol
  works the same way and adds a second protocol. *(derived)*

## Sources
- **P-14** A protocol keeps a list of its sources: each protocol it was imported from, with that protocol's name and
  author. Importing a protocol adds its source to the list it already has, so the whole chain is kept. The list is
  separate from the description, and the user can't edit it. The editor and the preview show it. A duplicate inherits
  it. *(the display and the inheritance are derived)* It holds at most 20 sources: an import that would pass 20 drops
  the oldest source after the first, so the original and the newest stay.

## Protocol editor
- **P-15** The editor has a name (1 to 100 characters, trimmed) and a description (up to 2000), with Cancel and Save,
  which are enabled once something changes. Cancel restores the saved values. **Done** goes back, or to the Private
  list. *(today)* Unsaved name and description input survives changes to the target list (Duplicate, Up, Down, Delete),
  and opening a target's editor and coming back. *(today)*
- **P-16** The target list shows each target's icon and name, with Edit, Duplicate, Up, Down and Delete. Up and Down
  swap a target with its neighbour, and do nothing at either end. *(today; the 2024 app wrapped around)* They step over
  hidden targets, which keep their places, so every move visibly changes the list (user, 2026-12-12).
- **P-17** **Add target** opens the target library (P-39). Its **Custom target** button opens the target editor with a
  blank target, which Save adds at the end of the list (user, 2026-12-26). Cancel in that editor discards the new
  target. *(the discard is derived)*
- **P-18** Duplicate inserts a copy before the original, named "<name> (copy)", with a new id, so the copy has its own
  history. *(today)* When that name is taken, the copy is named "<name> (copy 2)", and so on (P-25). *(derived)*
- **P-19** A protocol holds at most 30 targets, hidden ones included. At 30, Add target and Duplicate are disabled.
  *(today; counting hidden targets is derived)*
- **P-20** Hidden targets (P-22) are listed in a collapsed **Hidden** section under the target list, each with **Show**,
  **Edit** and **Delete** (user, 2026-12-12). Show returns the target to the end of the list. *(the position is
  derived)* Edit opens its target editor, and the target stays hidden. *(derived)* Delete opens P-21's choices without
  Hide. Each Show button is named for its target ("Show Squats"), and so are Edit and Delete. *(the last two are
  derived)*
- **P-38** On a phone the editor is one column, with one target per row. On a wide screen the name and the description
  are on the left, and the targets on the right in three columns. Each target shows all of P-16's buttons, and Edit is
  an icon that always shows. (user, 2026-12-24) In the two-column layout, the description box fits its text without
  an inner scrollbar and is at least four rows tall. It fits on opening, while editing, after Cancel and when the
  window is resized. On a phone it stays at four rows by default. (user, 2026-12-27)

## Target library
- **P-39** The app comes with a library of ready-made targets, each with a name, an icon, a description, metrics and
  levels. They are in 6 categories: Body, Strength, Cardio, Sports, Mobility and care, and Rest and recovery (user,
  2026-12-26). *(everything below is derived, except where it says otherwise)*
  - Each category has sections, such as Muscles and Lifting. The list shows all categories or one, and a search box
    finds targets by the start of the words in their names and sections, also in the plural. When none match, it looks in
    the descriptions.
  - The user ticks several and adds them at once (user, 2026-12-26). They go to the end of the list, in the order they
    were ticked. Ticks stay while the user searches or changes the category. Cancel, Escape, a press outside and Back
    add nothing, and don't ask. Custom target is disabled while something is ticked, so that it doesn't lose the ticks.
  - An added target is an ordinary target: it can be renamed and edited, and later changes to the library don't change
    it.
  - A target whose name the protocol has already, in capitals or not and hidden or not, can't be ticked, and the list
    says so (P-25). No more can be ticked than the protocol has room for (P-19).
  - Categories are only in the library: a protocol's own targets have none, and their list keeps the user's order (user,
    2026-12-26).
  - It works without a network (A-16).

## Deleting a target
- **P-21** Resetting the starter archives every target absent from the current starter, keeping its entries
  in statistics (P-42, user, 2026-12-27). Delete asks for confirmation, with four choices:

  | Choice | The target | Its entries |
  |---|---|---|
  | Cancel | unchanged | unchanged |
  | Hide | stays in the protocol, hidden (P-22) | kept, in statistics |
  | Archive | leaves the protocol; it returns only when the same library copy is imported again (P-13), or with the starter protocol (P-8) | kept, in statistics |
  | Delete | leaves the protocol | deleted, as far as this device knows them (P-35) |

- **P-22** A hidden target isn't shown in the tracker and isn't published (P-31). Duplicating its protocol keeps it
  hidden. Show restores it with its history (P-20).
- **P-35** Deleting entries with their protocol or target (P-6, P-21) covers only what this device has seen when the
  user confirms. The app doesn't check the rest of the account first (user, 2026-12-12). An entry this device had
  never seen is kept. For one it knew, the later of the deletion and the other device's change wins. Kept entries
  stay stored but don't show, not even in the statistics (S-8), unless a later edit of the protocol on another device
  brings the target back.
  *(everything after the second sentence is derived)*
- **P-23** *(later)* Cleaning up or compacting entries whose target is in no protocol.

## Target editor
- **P-24** Four tabs: Description, Icon, Metrics and Levels, with Cancel and Save. *(today, with "Parameters" renamed)*
  Cancel discards the edits without a question. Escape, a press outside and Back ask first when there are unsaved edits
  ([A-23](general.md)). (user, 2026-12-24)
- **P-25** The name is 1 to 50 characters and unique within the protocol. The description is optional, up to 1000.
  *(today)*
- **P-26** The icon comes from a fixed set. *(today)* The Icon tab shows the icons of the style and body that
  Settings chose ([A-26, A-32](general.md)). It offers every library icon and keeps the target's own icon
  available, showing a question mark for an unknown key. The icons are in the target library's categories and order (P-39),
  and have the names of its targets. *(derived)*
- **P-27** Up to 3 metrics, so a line holds at most 3 values besides its Done box (M-4). Each has a label (1 to 30
  characters, unique within the target), a type (number, large number or checkbox) and a default value. A new number
  metric defaults to 1, a checkbox to unticked. *(today)* Number defaults, like the values in lines (M-4), are whole
  numbers from 0 to 999. A large number, for example for metres or steps, goes from 0 to 99,999 and has larger step
  buttons (M-31) (user, 2026-12-26; *the limit is derived*). Done is built into every line (M-4), so it isn't a
  metric, and the label "done" is no longer reserved. *(derived)* Changing a metric's type gives it a new identity, so
  the values stored under the old type count as a removed metric's (M-21) (user, 2026-12-12). Changing between number
  and large number keeps the identity and the values, and the default when it is within the new limit. A value over
  999 then stays in its line until it is edited. *(derived)*
- **P-28** Up to 6 levels. Each has a label (1 to 30 characters, unique within the target), an intensity (0 to 10) and
  a recovery (0 to 14 days); out-of-range numbers are rounded and clamped. A new level is labelled "new", with
  intensity 1 and recovery 1. The order here is the order in the Entry modal (M-10). *(today; the order is derived)*
- **P-29** A target needs at least one level or one metric; Save refuses it otherwise. *(later: target types without
  either, such as a binary target; revisit after v1)*
- **P-30** Save keeps the target's id, so its entries stay attached through renames and edits. *(today)*

## Publishing
- **P-31** The protocol editor shows **Publish** to signed-in users only. Publishing copies the name, the description,
  the visible targets (not hidden ones) and the sources to the library, as a new copy with the user's name as author.
  The author can update or unpublish the copy later (P-36). The button reads "Published" until the protocol changes or the
  user leaves the editor. *(today; leaving out hidden targets is P-22's, and the
  sources are P-14's)* The app asks for confirmation first, because others can save what is published, and says when
  unsaved edits won't be in the copy. *(derived)* The description may be empty. *(today)* A protocol with no visible
  target can't be published: the server refuses it (user, 2026-12-12), and the editor disables Publish, with the reason.
  A published protocol takes at most 40,000 characters, counted as JSON without its hidden targets (user, 2026-12-25).
  Beyond that, Publish is disabled too, with the reason.
  When publishing fails, the editor shows the server's message as an alert and offers Publish again. *(today)* An
  account can have 5 protocols in the library at the same time. It can publish and update 10 times in 24 hours, both
  together, and unpublishing gives none of those back (user, 2026-12-25). With 5, Publish is disabled, with the reason.
  When the server
  doesn't answer, the app says that the copy may or may not be published; trying again makes no second one. The protocol's name must have visible characters,
  and none that turn the text around. *(derived)*
- **P-32** On Publish, the publisher chooses **Allow others to republish**, ticked by default. *(asking it in P-31's
  confirmation is derived)* When it's off, a copy imported from it (and that copy's duplicates) can be edited, but its
  Publish button is disabled, with the reason.
- **P-36** The author can update or unpublish a published protocol. Copies that others saved are theirs: they stay, and
  they don't follow the original (user, 2026-12-24; moved from v2 into v1, user, 2026-12-25).
  - **Update** replaces Publish in the editor while the protocol is in the library. It asks first, as Publish does, and
    *Allow others to republish* starts as it is for the published copy. Before it asks, the app finds out whether the
    protocol is in the library now, and an alert says so when it can't. *(derived)* The protocol keeps its place in the list, and the
    preview adds "updated <date>". Sending what is published already changes nothing and doesn't count.
  - **Unpublish** is in the editor, below the date of publication, and asks first. The Public list also has it, in
    **Published by you (n of 5)**, which lists everything the user has published, also when the private protocol is gone.
    It works while Update is disabled, too.
  - An update gives the published protocol a new id. So someone who saved the old version can save the new one as another
    protocol (P-13), and P-10 greys out only the version they have. *(derived)*
  - Copies published before there were updates don't say which protocol they came from. They can be unpublished in the
    Public list, but not updated: Publish makes a new one. *(derived)*
- **P-33** *(later)* Sending a protocol to a specific person (G-6).

## Linking targets
- **P-34** *(later)* Linking targets across protocols, for example with tags or categories, so that statistics can
  combine them. Until then, each protocol's targets are separate (P-5).

## Open questions
- Settled elsewhere: editing a target's metrics or levels leaves past entries as they were ([M-21](tracker.md)).
