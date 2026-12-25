# B1 · Local data and sync integrity

The sync core is sound. About 540 random runs of the real client code (3 devices, 2 tabs each) against the real server
all converged, with lost answers, overlapping syncs, wrong clocks, tiny pages and restored servers. The new restore
detection (#338) held in all of them and in Chromium. The one serious problem is outside that core: logging in after
using the app as a guest can silently replace the account's main protocol on every device. The other three findings are
narrow.

## Findings

### B1-01 · Logging in from guest mode can wipe out the account's customised starter protocol, without a word
**High · Reproduced · effort M**

The starter protocol has the same id, `standard`, on every device, and a protocol syncs as one record. An untouched
starter carries the lowest stamp and loses, as intended. But any edit a guest makes to it gets a real, current stamp.
When the guest then logs in to an existing account, that stock starter is newer than the account's own version and
replaces it on all devices.

Seen in Chromium, through the app's own screens:
1. The phone is signed in. Its starter is renamed "My training" and has an added target, Climbing, with an entry.
2. On a laptop: Continue as guest, hide one target of the starter, then log in to the same account.
3. On the phone, the name and Climbing are gone. The Climbing entry is still stored, but shows neither in the Tracker
   nor in the statistics, because no protocol and no archived target names it any more.

No question, warning or alert appeared on either device, and there is no way back in the app. With the data layer alone
and 40 entries on two added targets, all 40 stopped showing. The same happened when the guest had **deleted** the
starter (with either choice of P-6): the deletion won, and the account's protocol was gone.

- **Evidence:** `client/src/data/local-data.ts:11-31,48-57` (everything is queued with its own stamp),
  `client/src/data/write.ts:37-40` (only an untouched default gets the low stamp),
  `client/src/data/starter-protocol.ts:7` (the fixed id), `client/src/data/statistics.ts:32`.
- **Is it intended?** Partly. ADR 0020 (lines 88-92) records the user's decision that a sign-in merges by "last write
  wins per record", and accepts whole-protocol overwrites. Neither it nor the spec mentions this result, and
  `docs/PRODUCT.md:28` asks for "no silent data loss". So the fix needs a decision by the user.
- **Suggested fix:** when a guest's data joins an account, pull first. If the account already has its own `standard`,
  keep that one, save the guest's edited starter as a separate protocol (new protocol and target ids, its entries moved
  along), and drop a guest's deletion of the starter.

### B1-02 · Text typed in the last second is lost when the tab is reloaded or closed
**Low · Reproduced · effort S-M**

The Entry modal stores typed text one second after the last key. For a page that goes away sooner, it has a `pagehide`
handler that stores at once. In Chromium that write never finished: the browser ends the page before the several-step
database transaction is through. In 9 of 9 tries (close, reload, open another URL; 50, 300 and 700 ms after the last
key) the note was gone; at 1300 ms it was there in 3 of 3. The component test for `pagehide` passes because the page in
it lives on.

A-22 only promises that the modal "stores what it can", so this is a gap and not a broken rule. Switching apps on a
phone hides the page first, which gives the write more time; that wasn't tested.

- **Evidence:** `client/src/containers/entry-modal/use-entry-draft.ts:32,191,333-335`,
  `client/test/component/entry-autosave.test.jsx:102`.
- **Suggested fix:** on `pagehide`, also put the unsaved parts in `sessionStorage` or `localStorage`, which is written
  at once, with the cell and the data's generation. Offer or apply them at the next start.

### B1-03 · A clock that was ahead once makes that device win conflicts long after it is right again
**Low · Reproduced · effort M**

A device's stamps never go back. After one edit while its clock was 30 days ahead, every later edit there is stamped 30
days ahead too, until the real time catches up. The server cuts such a stamp to its own time plus 60 seconds at the
moment it arrives. So the device's edits count as made when they are sent, not when they were made.

Reproduced: the clock was ahead for one edit and then right for a day. This device edited a cell offline at 10:00,
another device edited the same cell at 13:00 and synced, and the first came online at 14:00. The 10:00 edit won. M-26
says that the later edit wins. It takes a clock that was wrong during an edit, plus a real conflict, so it is rare.

- **Evidence:** `shared/src/hlc.ts:45-50`, `client/src/data/write.ts:24-29`, `server/sync/sync.ts:173`.
- **Suggested fix:** when nothing is unsent and `meta.clock` is far ahead of the device's time, set it back to the
  newest stored stamp. The device then also needs a new node id: the server takes a lower stamp from the same node for
  a retry and ignores it (`server/sync/replay.ts:26`). `meta.node` also names the data's generation, so the two have to
  be separated first. Otherwise, write it down in ADR 0020 as accepted.

### B1-04 · After a restore, someone who signed up since the backup can only delete their data
**Low · Reproduced · effort S-M**

ADR 0020 says that accounts made since the backup don't come back. The device still holds all of that user's data, but
the app gives them no way to use it with an account. Seen in Chromium after such a restore:
1. "Your session has expired. Sign in again", and then "Invalid email or password".
2. Creating the account again asks to delete everything on the device. It also says "All its changes have been sent",
   which is no longer true.
3. Cancel keeps the data, but only for use as a guest. Continue as guest doesn't help: the device still belongs to the
   old account, so the next sign-up asks the same.

A user whose account was deleted from another device meets the same dead end (read in the code, not run). After a
restore it takes a sign-up since the last daily backup, so it is rare, but such a user can't sync what they have any
more.

- **Evidence:** `client/src/data/local-data.ts:48-57,62-66`, `client/src/contexts/auth.tsx:79,127-139`.
- **Suggested fix:** in that question, offer a third choice that keeps the data and moves it into the new account. If
  that is too much for v1, add the case to the restore steps in `scripts/restore-test.sh`, and reword "have been sent".

## Checked and sound
- **Convergence:** after every random run, all devices and the server held the same records, and no edit lost to one
  that it was based on. Breaking the restore check, or the rule of #135, on purpose made the same runs fail (13 and 10
  of 30), so the method does notice such errors.
- **Restore detection:** up to several restores per run, with lost answers and unsent changes, two tabs, deletions,
  wrong clocks and repeated log-ins. No restore came in the middle of a request; the server only reads the epoch first.
  In Chromium, two devices (one with two tabs) brought back everything made after the backup. An account with 4000
  entries sent it all again in 43 requests, well within the limit of 300 a minute.
- **A backup made while someone was syncing** can hold a counter older than the records. In 2 of 75 further runs with
  such a backup, a device then missed a change for good. The cause: the account has fewer records than changes made
  during the dump. With 30 records and 12 changes it corrected itself, so this isn't listed as a finding. Raising each
  counter to the account's highest revision when a new epoch is made would rule it out.
- **Account switching:** 60 random runs with two accounts, guest periods, two tabs and answers that arrive late. No
  entry reached the wrong account, and none was lost without having been counted as unsent.
- **Read, no problem found:** the hold on an open entry, the pause while the app is hidden, refused changes, replays of
  cut stamps, tombstones (kept for good), clearing the device, the Entry modal's parts and Undo.
- **Size limits:** the largest valid record (about 167 kB) is under the 256 kB request limit, so none is too big to
  sync.

## Not checked
- Safari, Firefox and real phones, including how long a hidden page may go on writing there.
- Full browser storage: Chromium didn't apply the small quota set for the test, so the messages weren't seen.
- A database upgrade while an old tab is frozen in the background.
- The runs used an in-memory MongoDB on one server process, not Atlas or several instances. The simulated devices used
  a stand-in for IndexedDB; only the scenarios named above ran in a real browser.
- Random runs covered entries. Protocols, settings and archived targets were tested only in the scenarios above.
