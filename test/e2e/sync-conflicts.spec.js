// Two devices on one account, offline and back (M6, epic #30 step 4): ADR 0020's scenarios and the spec's rules for
// changes that meet. Device A is the test's page, device B a second browser context.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { Appearance } from "./pages/appearance.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ApiLog } from "./pages/network.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { StatisticsPage } from "./pages/statistics.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

// The devices here are cut off from the server on purpose, and Chromium logs every request that fails so
const DISCONNECTED = {
	pattern: /^Failed to load resource: net::ERR_INTERNET_DISCONNECTED$/,
	issue: "https://github.com/Sebsterio/protocool/issues/30",
};

// Both devices must agree on which day is "today". A zone where it is about noon keeps midnight away from the run, also
// for the device whose clock is fast.
const hoursFromNoon = new Date().getUTCHours() - 12;
const noonZone = `Etc/GMT${hoursFromNoon < 0 ? "" : "+"}${hoursFromNoon}`;

test.use({ allowConsole: [DISCONNECTED], timezoneId: noonZone });

const FIVE_MINUTES = 5 * 60_000;

const deviceOf = (page) => ({
	page,
	context: page.context(),
	api: new ApiLog(page),
	app: new App(page),
	account: new AccountPage(page),
	tracker: new TrackerPage(page),
	days: new TrackerDays(page),
	modal: new EntryModal(page),
	protocols: new ProtocolsPage(page),
	editor: new ProtocolEditor(page),
	statistics: new StatisticsPage(page),
});

/**
 * A signs up, B signs in to the same account. Both are on the tracker and in sync. Without the Saved toast (A-36), so that
 * every message left is about a conflict.
 */
async function twoDevices({ page, newContext, watch }) {
	await new Appearance(page).startWith({ savedToast: false });
	const a = deviceOf(page);
	const user = await a.account.signUp("Conflict");
	await a.account.expectSynced();
	const pageB = await (await newContext()).newPage();
	watch(pageB);
	await new Appearance(pageB).startWith({ savedToast: false });
	const b = deviceOf(pageB);
	await b.account.goto();
	await b.account.login(user);
	await b.tracker.expectVisible();
	await b.account.expectSynced();
	return { a, b };
}

const goOffline = (...devices) => Promise.all(devices.map((d) => d.context.setOffline(true)));

/**
 * Back online, and everything the device had to say is said and heard. The device edited something while it was away,
 * and first shows that it couldn't send it: it really was cut off.
 */
async function reconnect({ context, tracker }) {
	await tracker.expectUnsent();
	await context.setOffline(false);
	await tracker.syncByHand();
}

/** Writes a cell through the Entry modal: the notes, then either a level tap (which closes it, M-12) or Done. */
async function log({ days, modal }, target, offset, { notes, sets, level }) {
	await days.open(target, offset);
	await expect(modal.title).toBeVisible();
	if (sets !== undefined) {
		await modal.addLog();
		await modal.fillMetric(0, "sets", sets);
	}
	if (notes !== undefined) await modal.notes.fill(notes);
	if (level) await modal.tapLevel(level);
	else await modal.close();
	await modal.expectClosed();
}

async function remove({ days, modal }, target, offset) {
	await days.clear(target, offset);
	await modal.dismiss();
}

/** What the cell holds, as its modal shows it. */
async function expectCell({ days, modal }, target, offset, { notes, lines, level }) {
	await days.open(target, offset);
	await modal.expectOpen("Edit entry");
	await expect(modal.notes).toHaveValue(notes);
	await expect(modal.lines()).toHaveCount(lines);
	await modal.expectLevelState(level, "true");
	await modal.close();
	await modal.expectClosed();
}

/** The device's stored entries of a target, on any day, tombstones included (IndexedDB, ADR 0022). */
async function storedEntries({ account }, targetId) {
	const { tables } = await account.localData();
	return tables.entries.filter((row) => row.targetId === targetId);
}

/** Nothing told the user that something was overwritten or lost. */
async function expectNoMessage({ app }) {
	await expect(app.messages()).toHaveCount(0);
}

test("ADR 0020: edits made offline reach the other device, and different cells of one day are all kept", async ({
	page,
	newContext,
	watch,
}) => {
	const { a, b } = await twoDevices({ page, newContext, watch });

	await goOffline(a);
	// B's earlier entry, which A doesn't have yet
	await log(b, "Back", 0, { level: "Medium" });
	await b.tracker.syncByHand();
	await goOffline(b);
	await log(a, "Shoulders", 0, { level: "Hard" });
	await log(b, "Chest", 0, { level: "Light" });
	await a.tracker.expectNoEntry("Back");

	await reconnect(a);
	await a.tracker.expectEntry("Back");
	await a.tracker.expectNoEntry("Chest");
	await reconnect(b);
	await a.tracker.syncByHand();

	for (const device of [a, b]) {
		for (const target of ["Shoulders", "Back", "Chest"]) await device.tracker.expectEntry(target);
		await expect(device.tracker.activityCount()).toHaveCount(3);
	}
});

for (const { order, earlierSyncsFirst } of [
	{ order: "the earlier edit syncs first", earlierSyncsFirst: true },
	{ order: "the later edit syncs first", earlierSyncsFirst: false },
]) {
	test(`M-26: both devices change one cell offline and ${order}: the later edit wins as a whole, without a message`, async ({
		page,
		newContext,
		watch,
	}) => {
		const { a, b } = await twoDevices({ page, newContext, watch });
		await goOffline(a, b);

		// The earlier edit has a line, notes and a level; the later one only a level
		await log(a, "Shoulders", 0, { sets: 7, notes: "earlier", level: "Light" });
		await log(b, "Shoulders", 0, { level: "Hard" });

		const [first, second] = earlierSyncsFirst ? [a, b] : [b, a];
		await reconnect(first);
		await reconnect(second);
		await first.tracker.syncByHand();

		for (const device of [a, b]) {
			await expectCell(device, "Shoulders", 0, { notes: "", lines: 0, level: "Hard" });
			await expectNoMessage(device);
		}
	});
}

test("#437, M-26: text that a closed tab couldn't store loses to a later edit on another device", async ({
	page,
	newContext,
	watch,
}) => {
	const { a, b } = await twoDevices({ page, newContext, watch });
	await a.days.open("Shoulders", 0);
	await a.modal.notes.fill("typed just before leaving");
	await page.goto("about:blank");

	await log(b, "Shoulders", 0, { sets: 7, level: "Hard" });
	await b.tracker.syncByHand();
	await a.tracker.goto();
	await a.tracker.expectVisible();
	await a.tracker.syncByHand();
	await b.tracker.syncByHand();

	for (const device of [a, b])
		await expectCell(device, "Shoulders", 0, { notes: "", lines: 1, level: "Hard" });
});

test("ADR 0020: delete against edit: the later one wins, in both directions", async ({
	page,
	newContext,
	watch,
}) => {
	const { a, b } = await twoDevices({ page, newContext, watch });
	await log(a, "Shoulders", 0, { notes: "old", level: "Light" });
	await log(a, "Chest", 0, { notes: "old", level: "Light" });
	await a.account.expectSynced();
	await b.tracker.syncByHand();
	await b.tracker.expectEntry("Shoulders");
	await b.tracker.expectEntry("Chest");

	await goOffline(a, b);
	// arms: deleted, then edited later. chest: edited, then deleted later
	await remove(a, "Shoulders", 0);
	await log(a, "Chest", 0, { notes: "edited before the delete" });
	await log(b, "Shoulders", 0, { notes: "edited after the delete" });
	await remove(b, "Chest", 0);

	// The later device syncs first, so the earlier changes arrive as stale ones
	await reconnect(b);
	await reconnect(a);
	await b.tracker.syncByHand();

	for (const device of [a, b]) {
		await expectCell(device, "Shoulders", 0, {
			notes: "edited after the delete",
			lines: 0,
			level: "Light",
		});
		await device.days.expectEmpty("Chest", 0);
		expect(await storedEntries(device, "standard-chest")).toMatchObject([{ deleted: true }]);
	}
});

test("#135: M-24: a device whose clock is fast takes over a later edit, warns before overwriting it, and not for its own", async ({
	page,
	newContext,
	watch,
}) => {
	// A's clock runs 5 minutes ahead of the server's
	await page.clock.install({ time: new Date(Date.now() + FIVE_MINUTES) });
	const { a, b } = await twoDevices({ page, newContext, watch });

	// A opens its own entry before that has been sent. The server stores it under an earlier stamp: no change to A
	await goOffline(a);
	await log(a, "Shoulders", 0, { notes: "fast", level: "Light" });
	await a.tracker.expectUnsent();
	await a.days.open("Shoulders", 0);
	await expect(a.modal.notes).toHaveValue("fast");
	await a.context.setOffline(false);
	await a.page.clock.fastForward(31_000); // the open entry is sent once nothing was typed for a while (M-29)
	await a.account.expectSynced();
	await a.modal.notes.fill("fast, saved again");
	await a.modal.close();
	await a.modal.expectClosed();
	await expectNoMessage(a);
	await a.account.expectSynced();

	await b.tracker.syncByHand();
	// B got A's entry under the stamp that the server stored: earlier than the one that A's clock gave it
	const sent = a.api.pushed().filter((c) => c.id.endsWith(":standard-shoulders"));
	const [received] = await storedEntries(b, "standard-shoulders");
	expect(received.hlc < sent.at(-1).hlc, "the server cut the fast clock's stamp").toBe(true);

	// A is editing the note while B changes it. A's clock stands still, so the pause after typing doesn't pass (M-30)
	await a.days.open("Shoulders", 0);
	await expect(a.modal.notes).toHaveValue("fast, saved again");
	await a.page.clock.pauseAt(Date.now() + FIVE_MINUTES + 60_000);
	await a.modal.notes.fill("A again");
	await log(b, "Shoulders", 0, { notes: "later, from B" });
	await b.account.expectSynced();
	await a.page.evaluate(() => globalThis.dispatchEvent(new Event("online")));
	await expect
		.poll(async () => (await storedEntries(a, "standard-shoulders"))[0].data.notes)
		.toBe("later, from B");

	await a.modal.close();
	await a.modal.expectWarning("Shoulders");
	await a.modal.useNewer();
	await a.modal.expectClosed();
	await a.page.clock.resume();
	await expectCell(a, "Shoulders", 0, { notes: "later, from B", lines: 0, level: "Light" });
});

test("#438, M-26: a device whose clock was ahead once doesn't win over a later edit", async ({
	page,
	newContext,
	watch,
}) => {
	await page.clock.install({ time: new Date(Date.now() + FIVE_MINUTES) });
	const { a, b } = await twoDevices({ page, newContext, watch });
	await log(a, "Back", 0, { level: "Light" });
	await a.account.expectSynced();
	await page.clock.setSystemTime(new Date());
	await a.tracker.syncByHand();

	await goOffline(a);
	await log(a, "Shoulders", 0, { level: "Light" });
	await b.tracker.syncByHand();
	await log(b, "Shoulders", 0, { level: "Hard" });
	await b.account.expectSynced();
	await reconnect(a);
	await b.tracker.syncByHand();
	for (const device of [a, b])
		await expectCell(device, "Shoulders", 0, { notes: "", lines: 0, level: "Hard" });
});

test("#438: a device's next edit of the same entry counts right after its clock is set back", async ({
	page,
	newContext,
	watch,
}) => {
	await page.clock.install({ time: new Date(Date.now() + FIVE_MINUTES) });
	const { a, b } = await twoDevices({ page, newContext, watch });
	await log(a, "Back", 0, { level: "Light" });
	await a.account.expectSynced();
	await page.clock.setSystemTime(new Date());
	await a.tracker.syncByHand();

	await log(a, "Back", 0, { level: "Hard" });
	await a.account.expectSynced();
	await b.tracker.syncByHand();
	for (const device of [a, b])
		await expectCell(device, "Back", 0, { notes: "", lines: 0, level: "Hard" });
});

test("M-29: the open entry isn't sent until its modal closes, and changes from elsewhere still arrive", async ({
	page,
	newContext,
	watch,
}) => {
	const { a, b } = await twoDevices({ page, newContext, watch });
	await a.days.open("Shoulders", 0);
	await a.modal.notes.fill("Half an edit");
	await a.modal.expectSaved(); // stored on this device

	await log(b, "Chest", 0, { level: "Light" });
	await b.account.expectSynced();
	await a.page.evaluate(() => globalThis.dispatchEvent(new Event("online")));
	await a.tracker.expectEntry("Chest");
	const sent = () => a.api.pushed().filter((c) => c.id.endsWith(":standard-shoulders"));
	expect(sent()).toEqual([]);

	await a.modal.close();
	await a.modal.expectClosed();
	await expect.poll(() => sent().length).toBe(1);
	await a.account.expectSynced();
	await b.tracker.syncByHand();
	await b.days.open("Shoulders", 0);
	await expect(b.modal.notes).toHaveValue("Half an edit");
});

test("#225: a device that starts while the server can't be reached sends its edits once it's back, without a reload", async ({
	page,
	newContext,
	watch,
}) => {
	const { a, b } = await twoDevices({ page, newContext, watch });

	// The app still loads, from the service worker
	await a.app.expectWorksOffline();
	await goOffline(a);
	await a.page.reload();
	await a.tracker.expectVisible();
	await log(a, "Shoulders", 0, { notes: "made while away", level: "Hard" });
	await expect(a.tracker.syncStatus).toHaveAccessibleName("Sync status: Not syncing");

	const back = a.api.mark();
	await a.context.setOffline(false);
	expect((await a.api.waitFor("GET", "/api/auth/get-session", { after: back })).status).toBe(200);
	await a.account.expectSynced();

	await b.tracker.syncByHand();
	await expectCell(b, "Shoulders", 0, { notes: "made while away", lines: 0, level: "Hard" });
});

test("P-35, P-21: deleting a target with its data covers what that device has seen, and keeps the rest unshown", async ({
	page,
	newContext,
	watch,
}) => {
	const { a, b } = await twoDevices({ page, newContext, watch });
	// Two entries that both devices know
	await log(a, "Shoulders", -2, { notes: "left alone", level: "Light" });
	await log(a, "Shoulders", -1, { notes: "old", level: "Light" });
	await a.account.expectSynced();
	await b.tracker.syncByHand();
	await b.days.expectLevel("Shoulders", -1, "done");

	await goOffline(a, b);
	await a.app.goTo("Protocols");
	await a.protocols.edit("Standard protocol");
	await a.editor.expectOpen();
	await a.editor.deleteTarget("Shoulders");
	await a.editor.done();
	await a.app.goTo("Tracker");
	// B, after that: a new entry, which A has never seen, and a change to one that A knew
	await log(b, "Shoulders", 0, { notes: "never seen by A", level: "Hard" });
	await log(b, "Shoulders", -1, { notes: "changed after the delete" });

	await reconnect(a);
	await reconnect(b);
	await a.tracker.syncByHand();

	for (const device of [a, b]) {
		await expect(device.tracker.target("Chest")).toBeVisible();
		await expect(device.tracker.target("Shoulders")).toHaveCount(0);
		await expect(device.tracker.activityCount()).toHaveCount(0);
		const rows = await storedEntries(device, "standard-shoulders");
		expect(
			rows
				.sort((x, y) => x.date.localeCompare(y.date))
				.map((row) => (row.deleted ? "deleted" : row.data.notes))
		).toEqual(["deleted", "changed after the delete", "never seen by A"]);
		await expectNoMessage(device);
	}
});

test("S-7, S-8: what a device archives stays in the statistics of both, with entries made elsewhere", async ({
	page,
	newContext,
	watch,
}) => {
	const { a, b } = await twoDevices({ page, newContext, watch });
	// P-42: only a non-starter can be deleted. Train a copy on both devices.
	await a.app.goTo("Protocols");
	await a.protocols.duplicate("Standard protocol");
	await a.protocols.activate("Standard protocol (copy)");
	await a.protocols.expectActivated("Standard protocol (copy)");
	await a.app.goTo("Tracker");
	await a.account.expectSynced();
	await b.tracker.syncByHand();
	await goOffline(a, b);
	await a.app.goTo("Protocols");
	await a.protocols.edit("Standard protocol (copy)");
	await a.editor.expectOpen();
	await a.editor.archiveTarget("Shoulders");
	await a.editor.done();
	await a.app.goTo("Tracker");
	// B doesn't know that yet, and trains the target
	await log(b, "Shoulders", 0, { sets: 7, level: "Hard" });
	await log(b, "Chest", 0, { level: "Light" });
	await reconnect(b);
	await reconnect(a);
	await b.tracker.syncByHand();

	for (const { statistics } of [a, b]) {
		await statistics.open();
		await expect(statistics.archived()).toHaveText(["Shoulders"]);
		await statistics.expectStreak(1); // "Chest" today
		await statistics.pickTarget("Shoulders");
		await statistics.expectVolumeThisWeek("1,400"); // 7 sets × the default 10 reps × 20 kg
	}

	// Another protocol becomes the current one, and the old one goes without its data: every target of it that has
	// entries is archived, "Shoulders" still once
	await a.app.goTo("Protocols");
	await a.protocols.activate("Standard protocol");
	await a.protocols.expectActivated("Standard protocol");
	await a.protocols.deleteKeepingData("Standard protocol (copy)");
	await a.app.goTo("Tracker");
	await a.account.expectSynced();
	await b.app.goTo("Tracker");
	await b.tracker.syncByHand();
	for (const { statistics } of [a, b]) {
		await statistics.open();
		await expect(statistics.archived()).toHaveText([
			"Chest (Standard protocol (copy))",
			"Shoulders (Standard protocol (copy))",
		]);
		await statistics.expectStreak(0); // the starter has no entries yet
		await statistics.pickTarget("Shoulders (Standard protocol (copy))");
		await statistics.expectVolumeThisWeek("1,400");
	}
});

test("#423: a guest who edited the starter protocol and logs in keeps both, on every device", async ({
	page,
	newContext,
	watch,
}) => {
	const a = deviceOf(page);
	const user = await a.account.signUp("Starter");
	await a.account.expectSynced();
	await a.editor.goto("standard");
	await a.editor.rename("My training");
	await a.editor.save();
	await expect(a.editor.saveButton).toBeDisabled();
	await a.editor.done();
	await a.account.expectSynced();

	const pageB = await (await newContext()).newPage();
	watch(pageB);
	const b = deviceOf(pageB);
	await b.account.goto();
	await b.account.continueAsGuest();
	await b.app.expectHeaderVisible();
	await b.editor.goto("standard");
	await b.editor.rename("Guest plan");
	await b.editor.save();
	await expect(b.editor.saveButton).toBeDisabled();
	await b.editor.done();
	await b.app.goTo("Tracker");
	await log(b, "Shoulders", 0, { notes: "as a guest", level: "Hard" });
	await b.app.goTo("Account");
	await b.account.login(user);
	await b.tracker.expectVisible(); // A-30
	await b.app.goTo("Account");
	await b.account.expectWelcome(user.name);
	await b.account.expectSynced();

	await a.app.goTo("Tracker");
	await a.tracker.syncByHand();
	for (const device of [b, a]) {
		await device.app.goTo("Tracker");
		await device.days.expectLevel("Shoulders", 0, "done");
		await device.app.goTo("Protocols");
		await device.protocols.openPrivate();
		await device.protocols.expectListed("My training");
		await device.protocols.expectListed("Guest plan");
	}
});

test("P-42: resetting an edited starter replaces the old copy on another device", async ({
	page,
	newContext,
	watch,
}) => {
	const { a, b } = await twoDevices({ page, newContext, watch });
	await a.editor.goto("standard");
	await a.editor.rename("My old starter");
	await a.editor.save();
	await a.editor.done();
	await a.account.expectSynced();
	await b.tracker.syncByHand();
	await b.app.goTo("Protocols");
	await b.protocols.expectListed("My old starter");
	await a.protocols.resetStarter("My old starter");
	await a.account.expectSynced();
	await b.app.goTo("Tracker");
	await b.tracker.syncByHand();
	await b.app.goTo("Protocols");
	await b.protocols.expectActivated("Standard protocol");
});
