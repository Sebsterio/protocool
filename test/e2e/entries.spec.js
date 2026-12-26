// The Entry modal journeys (M4a #160, acceptance tests for the spec in docs/spec/tracker.md). The modal, the tracker's
// cell display and Duplicate were built by #162. Every journey runs on the starter protocol's "Shoulders" target: three
// number metrics (sets, reps, kg; defaults 1, 10, 20) and the levels Light, Medium and Hard (recoveries 0, 1 and 2 days).
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { Appearance } from "./pages/appearance.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ApiLog } from "./pages/network.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

const TARGET = "Shoulders";

// The tallest cells, so that every line shows (A-20)
test.beforeEach(({ page }) => new Appearance(page).saveBeforeLoad({ cellHeight: 3 }));

// A guest with the starter protocol on the tracker
async function openAsGuest(page) {
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new TrackerPage(page).expectVisible();
}

// Adds a log with the three metrics filled in
async function addLogWith(modal, index, [sets, reps, kg]) {
	await modal.addLog();
	await modal.fillMetric(index, "sets", sets);
	await modal.fillMetric(index, "reps", reps);
	await modal.fillMetric(index, "kg", kg);
}

test("M-4, M-5, M-6, M-10, M-11, M-12, T-6, T-8: a past day takes two logs and a level, which survive a reload", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);

	// An empty cell opens with no lines (M-5); a past day offers Add log but not Add plan (M-6)
	await days.open(TARGET, -2);
	await modal.expectOpen("Add entry");
	await expect(modal.lines()).toHaveCount(0);
	await expect(modal.addLogButton).toBeVisible();
	await expect(modal.addPlanButton).toHaveCount(0);

	// A new line has the metrics' defaults and Done ticked (M-6)
	await modal.addLog();
	await expect(modal.lines()).toHaveCount(1);
	await expect(modal.metric(0, "sets")).toHaveValue("3");
	await expect(modal.metric(0, "reps")).toHaveValue("10");
	await expect(modal.metric(0, "kg")).toHaveValue("20");
	await expect(modal.done(0)).toBeChecked();
	await modal.fillMetric(0, "sets", 3);
	await addLogWith(modal, 1, [4, 8, 25]);
	await expect(modal.lines()).toHaveCount(2);

	// Tapping a level saves the lines with it and closes the modal; on a past day it is done (M-12)
	await modal.tapLevel("Hard");
	await modal.expectClosed();
	await days.expectLines(TARGET, -2, [
		["log", "3·10·20"],
		["log", "4·8·25"],
	]);
	await days.expectLevel(TARGET, -2, "done");

	// All of it is still there after a reload, and the modal shows it (M-11)
	await page.reload();
	await new TrackerPage(page).expectVisible();
	await days.expectLines(TARGET, -2, [
		["log", "3·10·20"],
		["log", "4·8·25"],
	]);
	await days.expectLevel(TARGET, -2, "done");
	await days.open(TARGET, -2);
	await modal.expectOpen("Edit entry");
	await expect(modal.lines()).toHaveCount(2);
	await expect(modal.metric(1, "kg")).toHaveValue("25");
	await modal.expectLevelState("Hard", "true");
	await modal.expectLevelState("Light", "false");
	await modal.close();
	await modal.expectClosed();
});

for (const [how, leave] of [
	["reloaded", (page) => page.reload()],
	["left for another address", (page) => page.goto("/protocols")],
])
	test(`#437, M-30: what was typed just before the page is ${how} is stored`, async ({ page }) => {
		const days = new TrackerDays(page);
		const modal = new EntryModal(page);
		await openAsGuest(page);
		await days.open(TARGET, 0);
		await modal.addLog();
		await modal.expectSaved();
		await modal.fillMetric(0, "kg", 77);
		await modal.notes.fill("typed at the last moment");
		await leave(page);

		await new TrackerPage(page).goto();
		await days.expectLines(TARGET, 0, [["log", "3·10·77"]]);
		await days.open(TARGET, 0);
		await expect(modal.notes).toHaveValue("typed at the last moment");
	});

test("#437, M-30: what was typed just before the tab is closed is stored", async ({
	page,
	context,
}) => {
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await new TrackerDays(page).open(TARGET, 0);
	await modal.notes.fill("typed at the last moment");
	const next = await context.newPage();
	// Closes as a user does, with the page's own events
	await Promise.all([page.waitForEvent("close"), page.close({ runBeforeUnload: true })]);

	await new TrackerPage(next).goto();
	await new TrackerDays(next).open(TARGET, 0);
	await expect(new EntryModal(next).notes).toHaveValue("typed at the last moment");
});

test("M-6, M-11, M-12, M-13, M-14, M-16, T-6, T-7, T-8, T-9: today takes a planned level with a long press, then a done one, then None", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);

	// Today offers both Add log and Add plan; a note tells of the long press (M-13)
	await days.open(TARGET, 0);
	await modal.expectOpen("Add entry");
	await expect(modal.addLogButton).toBeVisible();
	await expect(modal.addPlanButton).toBeVisible();
	await expect(modal.planNote).toBeVisible();

	// A plan is an unticked line; a long press on a level plans it, and its release does nothing else (M-12)
	await modal.addPlan();
	await expect(modal.done(0)).not.toBeChecked();
	await modal.longPressLevel("Medium");
	await modal.expectClosed();
	await days.expectLines(TARGET, 0, [["plan", "3·10·20"]]);
	await days.expectLevel(TARGET, 0, "planned");
	// Medium recovers for 1 day: tomorrow carries a planned tail, and the level's own cell carries none (T-7, T-9)
	await days.expectTail(TARGET, 1, "planned");
	await days.expectTail(TARGET, 0, null);

	// Reopened, the level shows as planned (M-11)
	await days.open(TARGET, 0);
	await modal.expectOpen("Edit entry");
	await modal.expectLevelState("Medium", "mixed");

	// Add a log, and tap Hard: the level is now done, with the plan still open
	await modal.addLog();
	await expect(modal.lines()).toHaveCount(2);
	await expect(modal.done(1)).toBeChecked();
	await modal.tapLevel("Hard");
	await modal.expectClosed();
	await days.expectLines(TARGET, 0, [
		["plan", "3·10·20"],
		["log", "3·10·20"],
	]);
	await days.expectLevel(TARGET, 0, "done");
	await days.expectTail(TARGET, 1, "done");
	await days.expectTail(TARGET, 2, "done");

	// None removes the level, saves and closes; the lines stay (M-14)
	await days.open(TARGET, 0);
	await modal.expectLevelState("Hard", "true");
	await modal.clearLevel();
	await modal.expectClosed();
	await days.expectLevel(TARGET, 0, null);
	await days.expectTail(TARGET, 1, null);
	await days.expectLines(TARGET, 0, [
		["plan", "3·10·20"],
		["log", "3·10·20"],
	]);
	await days.open(TARGET, 0);
	await modal.expectOpen("Edit entry");
	await expect(modal.noneButton).toHaveAttribute("aria-pressed", "true");
	await modal.close();
});

test("M-32, T-20, T-7: the last tick makes a planned level done, and unticking it plans the level again", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await days.open(TARGET, 0);
	await modal.addPlan();
	await modal.longPressLevel("Medium");
	await modal.expectClosed();
	for (const [isTicked, state] of [
		[true, "done"],
		[false, "planned"],
	]) {
		await days.open(TARGET, 0);
		await modal.done(0).setChecked(isTicked);
		await modal.expectLevelState("Medium", isTicked ? "true" : "mixed");
		await modal.close();
		await days.expectLevel(TARGET, 0, state);
		await days.expectTail(TARGET, 1, state);
	}
});

test("M-6, M-8, M-9, M-12, M-20, T-8: a future plan stays a plan when the clock moves on, and is then ticked done", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await page.clock.install({ time: new Date("2026-12-10T10:00:00Z") });
	await openAsGuest(page);

	// A future day offers Add plan but not Add log; its plan can't be ticked done (M-6, M-8)
	await days.open(TARGET, 2);
	await modal.expectOpen("Add entry");
	await expect(modal.addPlanButton).toBeVisible();
	await expect(modal.addLogButton).toHaveCount(0);
	await modal.addPlan();
	await expect(modal.done(0)).not.toBeChecked();
	await expect(modal.done(0)).toBeDisabled();
	await modal.fillMetric(0, "sets", 5);
	await modal.close();
	await modal.expectClosed();
	await days.expectLines(TARGET, 2, [["plan", "5·10·20"]]);

	// Three days later that day is in the past: the plan is still a plan (M-9)
	await page.clock.setSystemTime(new Date("2026-12-13T10:00:00Z"));
	await page.reload();
	await new TrackerPage(page).expectVisible();
	await days.expectLines(TARGET, -1, [["plan", "5·10·20"]]);

	// and it can be ticked done on the past day
	await days.open(TARGET, -1);
	await modal.expectOpen("Edit entry");
	await expect(modal.done(0)).not.toBeChecked();
	await expect(modal.done(0)).toBeEnabled();
	await modal.done(0).check();
	await modal.close();
	await modal.expectClosed();
	await days.expectLines(TARGET, -1, [["log", "5·10·20"]]);
});

test("M-18, D-1, D-2, D-3, M-19: Duplicate onto a filled day asks to confirm, and Cancel leaves the destination as it was", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);

	// Duplicate is disabled on an empty cell (M-18)
	await days.open(TARGET, -1);
	await modal.expectOpen("Add entry");
	await expect(modal.duplicateButton).toBeDisabled();
	await modal.close();
	await modal.expectClosed();

	// The destination: a log and a Light level two days ago
	await days.open(TARGET, -2);
	await modal.expectOpen("Add entry");
	await addLogWith(modal, 0, [9, 9, 9]);
	await modal.tapLevel("Light");
	await modal.expectClosed();
	await days.expectLines(TARGET, -2, [["log", "9·9·9"]]);

	// The source: a different log and a Medium level yesterday
	await days.open(TARGET, -1);
	await modal.expectOpen("Add entry");
	await addLogWith(modal, 0, [5, 10, 20]);
	await modal.tapLevel("Medium");
	await modal.expectClosed();

	// Pick mode: Escape cancels, and the source's modal returns (D-1)
	await days.open(TARGET, -1);
	await modal.expectOpen("Edit entry");
	await modal.duplicate();
	await modal.expectPicking(true);
	await expect(modal.dialog).toHaveCount(0);
	await page.keyboard.press("Escape");
	await modal.expectPicking(false);
	await modal.expectOpen("Edit entry");
	await expect(modal.metric(0, "sets")).toHaveValue("5");

	// Pick the filled cell: the app asks to confirm (D-3), and Cancel leaves the destination as it was
	await modal.duplicate();
	await modal.expectPicking(true);
	await days.press(TARGET, -2);
	await expect(modal.confirm).toBeVisible();
	await modal.confirmCancelButton.click();
	await expect(modal.confirm).toHaveCount(0);
	await modal.expectPicking(true);
	await days.expectLines(TARGET, -2, [["log", "9·9·9"]]);

	// Replace writes the copy at once (D-1, D-2), and its toast's Undo brings back what was there (D-7)
	await days.press(TARGET, -2);
	await modal.replace();
	await modal.expectPicking(false);
	await expect(modal.dialog).toHaveCount(0);
	await days.expectLines(TARGET, -2, [["log", "5·10·20"]]);
	await expect(modal.toast).toContainText("Copied");
	await modal.undo();
	await days.expectLines(TARGET, -2, [["log", "9·9·9"]]);
	await days.open(TARGET, -2);
	await modal.expectLevelState("Light", "true");
	await modal.expectLevelState("Medium", "false");
	await modal.close();
	await days.expectLines(TARGET, -1, [["log", "5·10·20"]]);
});

test("M-18, D-8, D-7: Move in the modal takes the entry to another day, and Undo brings it back", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await days.open(TARGET, -1);
	await addLogWith(modal, 0, [5, 10, 20]);
	await modal.moveButton.click(); // stores the line first
	await days.press(TARGET, -2);
	await days.expectLines(TARGET, -2, [["log", "5·10·20"]]);
	await days.expectEmpty(TARGET, -1);
	await modal.undo();
	await days.expectLines(TARGET, -1, [["log", "5·10·20"]]);
	await days.expectEmpty(TARGET, -2);
});

test("D-1, D-2, D-6: Duplicate to another row copies the matching values, and its toast's Undo empties the cell again", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);

	// The source: arms (sets, reps, kg) yesterday, with the level Hard
	await days.open(TARGET, -1);
	await modal.expectOpen("Add entry");
	await addLogWith(modal, 0, [5, 10, 20]);
	await modal.tapLevel("Hard");
	await modal.expectClosed();

	// chest has the same metrics under ids of its own, so nothing is skipped
	await days.duplicate(modal, TARGET, -1, "Chest", -2);
	await days.expectLines("Chest", -2, [["log", "5·10·20"]]);
	await days.expectLevel("Chest", -2, "done");
	await expect(modal.toast).toContainText("Copied");
	await expect(modal.toast).not.toContainText("Skipped");

	// cardio (mins, km) has none of them
	await days.duplicate(modal, TARGET, -1, "Cardio", -2);
	await days.expectLines("Cardio", -2, [["log", "?·?"]]);
	await days.expectLevel("Cardio", -2, "done");
	await expect(modal.toast).toContainText(
		"Skipped sets (1 value), reps (1 value) and kg (1 value)"
	);
	await modal.undo();
	await expect(modal.toast).toHaveCount(0);
	await days.expectEmpty("Cardio", -2);
	await days.expectLines(TARGET, -1, [["log", "5·10·20"]]);
});

test("M-20, M-28, M-30, M-33: the modal stores each edit by itself, and its toast or Ctrl+Z takes them back", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await days.open(TARGET, -1);
	await addLogWith(modal, 0, [3, 10, 20]);
	await modal.close();
	await days.expectLines(TARGET, -1, [["log", "3·10·20"]]);
	await expect(modal.toast).toContainText("Saved Shoulders");
	await modal.dismiss();

	// Stored while the modal is open, after a pause in typing or on leaving the field: the cell behind it shows it
	await days.open(TARGET, -1);
	await modal.expectSaved(false);
	await modal.fillMetric(0, "sets", 4);
	await modal.expectSaved();
	await days.expectLines(TARGET, -1, [["log", "4·10·20"]]);
	await modal.fillMetric(0, "sets", 5);
	await modal.notes.focus();
	await days.expectLines(TARGET, -1, [["log", "5·10·20"]]);
	await page.reload();
	await new TrackerPage(page).expectVisible();
	await days.expectLines(TARGET, -1, [["log", "5·10·20"]]);

	// Escape closes it like Done does
	await days.open(TARGET, -1);
	await modal.fillMetric(0, "sets", 6);
	await modal.expectSaved();
	await modal.notes.fill("Kept");
	await page.keyboard.press("Escape");
	await modal.expectClosed();
	await days.expectLines(TARGET, -1, [["log", "6·10·20"]]);
	await modal.hideToastButton.click();
	await expect(modal.toast).toHaveCount(0);
	await page.keyboard.press("Control+z");
	await days.expectLines(TARGET, -1, [["log", "5·10·20"]]);
	await days.open(TARGET, -1);
	await modal.fillMetric(0, "sets", 6);
	await modal.notes.fill("Kept");
	await modal.close();
	await modal.expectClosed();
	await days.expectLines(TARGET, -1, [["log", "6·10·20"]]);
	await expect(modal.toast).toHaveCount(0);

	// Undo takes back all edits of the opening that emptied the entry
	await days.open(TARGET, -1);
	await expect(modal.notes).toHaveValue("Kept");
	await modal.notes.fill("");
	await modal.removeLine(0);
	await modal.close();
	await modal.expectClosed();
	await expect(modal.toast).toContainText("Deleted Shoulders");
	await modal.undo();
	await days.expectLines(TARGET, -1, [["log", "6·10·20"]]);
});

test("M-17: Clear in the quick bar removes the entry at once, and Undo restores it", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);

	// An entry with a log and a level
	await days.open(TARGET, -1);
	await modal.expectOpen("Add entry");
	await addLogWith(modal, 0, [3, 10, 20]);
	await modal.tapLevel("Hard");
	await modal.expectClosed();
	await days.expectLines(TARGET, -1, [["log", "3·10·20"]]);

	// No confirmation: the cell is empty and a toast offers Undo and Dismiss
	await days.clear(TARGET, -1);
	await days.expectEmpty(TARGET, -1);
	await expect(modal.toast).toBeVisible();
	await expect(modal.dismissButton).toBeVisible();

	// Undo restores the lines and the level
	await modal.undo();
	await days.expectLines(TARGET, -1, [["log", "3·10·20"]]);
	await days.expectLevel(TARGET, -1, "done");

	// Ctrl+Z does the same (#416)
	await days.clear(TARGET, -1);
	await days.expectEmpty(TARGET, -1);
	await page.keyboard.press("Control+z");
	await days.expectLines(TARGET, -1, [["log", "3·10·20"]]);
	await expect(modal.toast).toHaveCount(0);

	// The restored entry is stored again: it survives a reload
	await page.reload();
	await new TrackerPage(page).expectVisible();
	await days.expectLines(TARGET, -1, [["log", "3·10·20"]]);
	await days.expectLevel(TARGET, -1, "done");

	// Dismiss only closes the toast: the entry stays deleted
	await days.clear(TARGET, -1);
	await expect(modal.toast).toBeVisible();
	await modal.dismiss();
	await expect(modal.toast).toHaveCount(0);
	await days.expectEmpty(TARGET, -1);
});

test("M-24: #219: an entry changed in another tab isn't overwritten unasked", async ({
	page,
	context,
	watch,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await page.clock.install();
	await openAsGuest(page);
	await days.open(TARGET, -1);
	await addLogWith(modal, 0, [3, 10, 20]);
	await modal.close();
	await days.expectLines(TARGET, -1, [["log", "3·10·20"]]);

	const page2 = await context.newPage();
	watch(page2);
	const days2 = new TrackerDays(page2);
	const modal2 = new EntryModal(page2);
	await page2.goto("/");
	await new TrackerPage(page2).expectVisible();
	await days2.expectLines(TARGET, -1, [["log", "3·10·20"]]);

	// Open here, saved there: the open modal shows it (M-24)
	await days.open(TARGET, -1);
	await modal.expectOpen("Edit entry");
	await days2.open(TARGET, -1);
	await modal2.fillMetric(0, "sets", 6);
	await modal2.close();
	await modal2.expectClosed();
	await expect(modal.metric(0, "sets")).toHaveValue("6");

	// The clock of both tabs stands still, so neither stores a number before Done is pressed (M-30). The bar takes presses
	// a moment after it appears
	await page.clock.pauseAt(Date.now() + 60_000);
	const openIn = async (tab) => {
		await tab.press(TARGET, -1);
		await page.clock.fastForward(1000);
		await tab.open(TARGET, -1);
	};

	// Both edit the lines: the second Done asks first, and Cancel returns to the edits
	await openIn(days2);
	await modal.fillMetric(0, "sets", 5);
	await modal2.fillMetric(0, "sets", 7);
	await modal2.close();
	await modal2.expectClosed();
	await modal.close();
	await modal.expectWarning("were changed in another tab or on another device");
	await modal.cancelWarning();
	await expect(modal.metric(0, "sets")).toHaveValue("5");
	await page.clock.fastForward(1000); // for the grid's own timers
	await days2.expectLines(TARGET, -1, [["log", "7·10·20"]]);

	// Saved there once more while the warning shows: Overwrite asks again
	await modal.close();
	await modal.expectWarning("were changed in");
	await openIn(days2);
	await modal2.fillMetric(0, "sets", 8);
	await modal2.close();
	await modal2.expectClosed();
	await modal.overwrite();
	await modal.expectWarning("were changed again in");
	// The modal can't be edited under the warning, whose Overwrite saves what was there before
	await modal.typeBehindWarning("6");
	await expect(modal.warning).toBeVisible();
	await expect(modal.metric(0, "sets")).toHaveValue("5");
	await expect(modal.notes).toHaveValue("");
	await page.clock.fastForward(1000);
	await days2.expectLines(TARGET, -1, [["log", "8·10·20"]]);
	await modal.overwrite();
	await modal.expectClosed();
	await page.clock.fastForward(1000);
	await days.expectLines(TARGET, -1, [["log", "5·10·20"]]);
	await days2.expectLines(TARGET, -1, [["log", "5·10·20"]]);
});

test("M-17: #219: Undo leaves an entry that was saved in another tab since, and says so", async ({
	page,
	context,
	watch,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await days.open(TARGET, -1);
	await addLogWith(modal, 0, [3, 10, 20]);
	await modal.close();
	await days.expectLines(TARGET, -1, [["log", "3·10·20"]]);

	const page2 = await context.newPage();
	watch(page2);
	const days2 = new TrackerDays(page2);
	const modal2 = new EntryModal(page2);
	await page2.goto("/");
	await new TrackerPage(page2).expectVisible();
	await days2.expectLines(TARGET, -1, [["log", "3·10·20"]]);

	await days.clear(TARGET, -1);
	await expect(modal.toast).toContainText("Deleted");
	await days2.expectEmpty(TARGET, -1);
	await days2.open(TARGET, -1);
	await addLogWith(modal2, 0, [9, 10, 20]);
	await modal2.close();
	await days.expectLines(TARGET, -1, [["log", "9·10·20"]]);
	await modal.undo();
	await expect(modal.overtakenToast).toBeVisible();
	await expect(modal.overtakenDismissButton).toBeFocused();
	await days.expectLines(TARGET, -1, [["log", "9·10·20"]]);

	// It closes by itself once the mouse has left it: a click doesn't hold it open as the keyboard does (M-17)
	await page.mouse.move(0, 0);
	await expect(modal.overtakenToast).toHaveCount(0, { timeout: 15000 });
});

test("M-4, M-11, M-12, M-13, T-6, T-8: lines and the level's state sync across two browsers", async ({
	page,
	newContext,
	watch,
}) => {
	const account = new AccountPage(page);
	const api = new ApiLog(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);

	// Browser A: sign up, log a line with a done level on a past day, plan a line with a planned level today
	const user = await account.signUp("Entries");
	await tracker.expectVisible();

	await days.open(TARGET, -1);
	await modal.expectOpen("Add entry");
	await addLogWith(modal, 0, [4, 6, 30]);
	await modal.tapLevel("Hard");
	await modal.expectClosed();
	expect(
		(
			await api.waitForPush(
				(c) =>
					c.type === "entry" &&
					c.data?.level?.done === true &&
					c.data.details.length === 1 &&
					c.data.details[0].done === true
			)
		).status
	).toBe(200);

	await days.open(TARGET, 0);
	await modal.expectOpen("Add entry");
	await modal.addPlan();
	await modal.longPressLevel("Medium");
	await modal.expectClosed();
	await days.expectLines(TARGET, 0, [["plan", "3·10·20"]]);
	await days.expectLevel(TARGET, 0, "planned");
	expect(
		(
			await api.waitForPush(
				(c) =>
					c.type === "entry" &&
					c.data?.level?.done === false &&
					c.data.details.length === 1 &&
					c.data.details[0].done === false
			)
		).status
	).toBe(200);
	await account.expectSynced();

	// Browser B: signs in and sees the same lines and level states
	const second = await newContext();
	try {
		const pageB = await second.newPage();
		watch(pageB);
		const accountB = new AccountPage(pageB);
		const trackerB = new TrackerPage(pageB);
		const apiB = new ApiLog(pageB);
		const daysB = new TrackerDays(pageB);
		const modalB = new EntryModal(pageB);

		await accountB.goto();
		await accountB.login(user);
		await trackerB.expectVisible();
		await accountB.expectSynced();
		await pageB.reload();
		await trackerB.expectVisible();
		await daysB.expectLines(TARGET, -1, [["log", "4·6·30"]]);
		await daysB.expectLevel(TARGET, -1, "done");
		await daysB.expectLines(TARGET, 0, [["plan", "3·10·20"]]);
		await daysB.expectLevel(TARGET, 0, "planned");

		// B logs today: ticks the plan done and taps Hard; the level becomes done
		await daysB.open(TARGET, 0);
		await modalB.expectOpen("Edit entry");
		await modalB.expectLevelState("Medium", "mixed");
		await modalB.done(0).check();
		await modalB.tapLevel("Hard");
		await modalB.expectClosed();
		await daysB.expectLines(TARGET, 0, [["log", "3·10·20"]]);
		await daysB.expectLevel(TARGET, 0, "done");
		expect(
			(
				await apiB.waitForPush(
					(c) =>
						c.type === "entry" &&
						c.data?.level?.done === true &&
						c.data.details[0]?.done === true &&
						c.data.details.length === 1
				)
			).status
		).toBe(200);
		await accountB.expectSynced();

		// A picks it up when the browser comes back online, without a reload
		await page.evaluate(() => globalThis.dispatchEvent(new Event("online")));
		await days.expectLines(TARGET, 0, [["log", "3·10·20"]]);
		await days.expectLevel(TARGET, 0, "done");
		await days.expectLines(TARGET, -1, [["log", "4·6·30"]]);
	} finally {
		await second.close();
	}
});

test("A-22: Back closes only the open modal, which stores what was typed, and the next Back leaves the page", async ({
	page,
}) => {
	const app = new App(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	const protocols = new ProtocolsPage(page);
	await openAsGuest(page);
	await app.goTo("Protocols");
	await protocols.expectOpen();
	await app.goTo("Tracker");
	await tracker.expectVisible();

	await days.open(TARGET, -2);
	await modal.notes.fill("Typed");
	await page.goBack();
	await modal.expectClosed();
	await tracker.expectVisible();
	await days.open(TARGET, -2);
	await expect(modal.notes).toHaveValue("Typed");

	// Closed in another way, the modal leaves nothing behind in the history: one Back leaves the page
	await modal.close();
	await modal.expectClosed();
	await app.expectNoDialogStep();
	await page.goBack();
	await protocols.expectOpen();

	// Forward returns to the page, without the modal
	await page.goForward();
	await tracker.expectVisible();
	await modal.expectClosed();
});

test("A-22: a reload with the modal open leaves nothing behind in the history", async ({
	page,
}) => {
	const app = new App(page);
	const modal = new EntryModal(page);
	const protocols = new ProtocolsPage(page);
	await openAsGuest(page);
	await app.goTo("Protocols");
	await protocols.expectOpen();
	await app.goTo("Tracker");
	await new TrackerDays(page).open(TARGET, -2);
	await modal.expectOpen("Add entry");
	await page.reload();
	await new TrackerPage(page).expectVisible();
	await app.expectNoDialogStep();
	await page.goBack();
	await protocols.expectOpen();
});

test("M-10, M-15, M-25: on a narrow phone the rows don't wrap, and Custom saves on its second tap", async ({
	page,
}) => {
	await page.setViewportSize({ width: 360, height: 740 });
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);

	await days.open(TARGET, 0);
	await modal.addLog();
	await modal.expectRows();
	const { x } = await modal.customButton.boundingBox();
	await modal.openCustom();
	expect((await modal.customButton.boundingBox()).x).toBeCloseTo(x, 1);
	await modal.fillIntensity(7);
	await modal.expectCustomFits();
	await modal.customButton.click();
	await modal.expectLevelsShown();
	await modal.close();
	await days.expectLevel(TARGET, 0, "done");

	// The level has no button of its own, so the modal opens on its inputs (M-21)
	await days.open(TARGET, 0);
	await expect(modal.customButton).toHaveAttribute("aria-pressed", "true");
	await modal.expectIntensity(7);
	await modal.customButton.click();
	await modal.expectLevelsShown();
	await modal.expectOpen("Edit entry");
	await modal.expectRows();
	await modal.expectLongLabelCut();
	await modal.expectLevelsScroll();
	await modal.customButton.click();
	await modal.expectIntensity(7);
	await modal.close();
	await days.expectLevel(TARGET, 0, "done");
});

for (const [width, height] of [
	[320, 568],
	[360, 740],
	[1280, 500],
])
	test(`M-6: the add buttons stay fully visible after each new line (${width} x ${height})`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		const modal = new EntryModal(page);
		await openAsGuest(page);
		await new TrackerDays(page).open(TARGET, 0);
		for (let count = 1; count <= 8; count++) {
			// By the keyboard, because a click would first scroll the button into view
			await (count % 2 ? modal.addLogButton : modal.addPlanButton).press("Enter");
			await expect(modal.lines()).toHaveCount(count);
			await modal.expectAddButtonsInView();
		}
		// Also when the row of step buttons goes with the same press (M-31)
		await modal.metric(7, "sets").click();
		await expect(modal.stepButton("+1 sets")).toBeVisible();
		await modal.addLogButton.click();
		await expect(modal.lines()).toHaveCount(9);
		await expect(modal.stepButton("+1 sets")).toHaveCount(0);
		await modal.expectAddButtonsInView();
	});

test("P-27, M-31, M-25: three large numbers, their Done box and their step buttons fit a narrow phone", async ({
	page,
}) => {
	await page.setViewportSize({ width: 360, height: 740 });
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const editor = new ProtocolEditor(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await tracker.target(TARGET).click();
	await editor.openTargetTab("Metrics");
	for (const row of [1, 2, 3]) await editor.setMetric(row, "Large number", 99999);
	await editor.saveTarget();

	await days.open(TARGET, 0);
	await modal.addLog();
	await modal.metric(0, "sets").click();
	await expect(modal.stepButton("+1000 sets")).toBeVisible();
	await modal.expectNumbersFit();
	await modal.stepButton("−100 sets").click({ delay: 700 });
	await expect(modal.metric(0, "sets")).toHaveValue("99899");
	await modal.close();
	await modal.expectClosed();

	await days.press(TARGET, 0);
	await tracker.pressQuick(tracker.quickButton("Log/Plan"));
	await tracker.pressQuick(tracker.quickInput("reps"));
	await expect(tracker.quickButton("+1000 reps")).toBeVisible();
	await modal.expectNumbersFit(tracker.quickBar);
});

test("M-27: one column on a phone; on a wide screen Details is on the left, Notes and Level on the right", async ({
	page,
}) => {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await days.open(TARGET, 0);
	await modal.addLog();
	await page.setViewportSize({ width: 390, height: 844 });
	await modal.expectSections(false);
	// The narrowest wide screen
	await page.setViewportSize({ width: 700, height: 800 });
	await modal.expectSections(true);
	await modal.expectRows();
	// Room to spare in the level row
	await page.setViewportSize({ width: 1280, height: 800 });
	await modal.expectLevelsSlideWhole();
});

test("#423: on a very low screen, as with a 200% font size on a phone, the whole modal scrolls", async ({
	page,
}) => {
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await new TrackerDays(page).open(TARGET, -1);
	await modal.expectOpen("Add entry");
	await page.setViewportSize({ width: 320, height: 332 });
	await modal.notes.scrollIntoViewIfNeeded();
	await modal.notes.fill("Easy");
	await expect(modal.notes).toBeInViewport({ ratio: 1 });
	await modal.doneButton.scrollIntoViewIfNeeded();
	await expect(modal.doneButton).toBeInViewport({ ratio: 1 });
	await modal.duplicateButton.scrollIntoViewIfNeeded();
	await expect(modal.duplicateButton).toBeInViewport({ ratio: 1 });
	await modal.doneButton.click();
	await modal.expectClosed();
});
