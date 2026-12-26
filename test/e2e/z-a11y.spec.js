// Accessibility scans (axe-core, WCAG 2.2 AA) of each core page: the pages the e2e core flows visit.
// Named z-… so it runs last: it publishes a protocol, and publish-browse.spec.js expects an empty public list (the specs
// share one database and run in file-name order).
import AxeBuilder from "@axe-core/playwright";

import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { Appearance, COMBINATIONS } from "./pages/appearance.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { SettingsPage } from "./pages/settings.js";
import { StatisticsPage } from "./pages/statistics.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** A line in a cell and the count of the hidden ones (T-8). */
const CELL_TEXT = /class="pill__(line|more)/;

// What axe leaves unmeasured for a known reason that isn't the colours:
// - Text over a gradient. The only gradients on the scanned pages are the tracker's cells and a planned level's button,
//   and the unit test of the tokens (client/test/unit/contrast.test.js) covers the text on them.
// - Text in a cell that a recovery tail crosses in the Vivid skin: a pseudo-element draws the tail beside the pill (T-23).
//   The unit test covers the text on the pill's background.
// - A snippet partly scrolled out of sight at the end of the preview's list, or a level at the end of the Entry modal's
//   level row (M-10). The others are measured. For a single character out of sight, axe says "too short" instead; with a
//   background found, that would be a measured contrast that's too low.
// - The lines of the selected cell (T-16), whose pill lies over other cells. They have the colours of the other cells' lines.
// - The dots in a cell's line, for which axe says "too short". They have the line's colours, and the line is measured.
// - The date at the edge of the tracker, under the sticky column, or under the pick banner. The other dates are measured.
const isCoveredElsewhere = (node, selectedCell) =>
	node.html.includes('class="pill__separator') ||
	node.any.some(
		({ data }) =>
			(selectedCell &&
				data?.messageKey === "bgOverlap" &&
				node.target.join(" ").includes(selectedCell)) ||
			(data?.messageKey === "elmPartiallyObscured" &&
				/\.snippet|\.level-button__/.test(node.target.join(" "))) ||
			(data?.messageKey === "shortTextContent" &&
				!data.bgColor &&
				/\.snippet/.test(node.target.join(" "))) ||
			(data?.messageKey === "bgGradient" &&
				(CELL_TEXT.test(node.html) || node.html.includes('class="level-button__'))) ||
			(data?.messageKey === "pseudoContent" && CELL_TEXT.test(node.html)) ||
			(data?.messageKey === "bgOverlap" && node.html.includes('class="tracker-column__head-item"'))
	);

// Scans the page as it is, then its contrast in every theme and mode (A-14). Returns the violated rule ids (sorted, one
// entry per rule); an unmeasured contrast counts as a violation. A page's test asserts its exact list.
async function violatedRules(page, label, selectedCell) {
	const appearance = new Appearance(page);
	await appearance.changeFromAnotherTab(COMBINATIONS[0]);
	const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
	for (const combination of COMBINATIONS) {
		await appearance.changeFromAnotherTab(combination);
		const id = `color-contrast (${combination.theme}, ${combination.colorMode})`;
		const result = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
		violations.push(...result.violations.map((v) => ({ ...v, id })));
		for (const v of result.incomplete) {
			const nodes = v.nodes.filter((node) => !isCoveredElsewhere(node, selectedCell));
			if (nodes.length) violations.push({ ...v, id: `incomplete ${id}`, nodes });
		}
	}
	await appearance.changeFromAnotherTab(COMBINATIONS[0]);
	for (const v of violations) {
		console.log(
			`AXE ${label} | ${v.id} | ${v.impact} | ${v.nodes.length} nodes | ${v.nodes[0].target.join(" ")} | ${v.nodes[0].any[0]?.message ?? v.help}`
		);
	}
	if (!violations.length) console.log(`AXE ${label} | none`);
	return violations.map((v) => v.id).sort();
}

test("Account page, visitor view", async ({ page }) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.expectChoices();
	expect(await violatedRules(page, "account-visitor")).toEqual([]);
});

test("Account page, register form", async ({ page }) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.openRegisterForm();
	expect(await violatedRules(page, "account-register")).toEqual([]);
});

test("Account page, login form", async ({ page }) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.logIn.click();
	await expect(account.loginSubmit).toBeVisible();
	expect(await violatedRules(page, "account-login")).toEqual([]);
});

test("A-37, A-38: the form for a forgotten password, and the pages of the links in emails", async ({
	page,
}) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.openForgotForm();
	expect(await violatedRules(page, "account-forgot")).toEqual([]);
	await page.goto("/reset-password#token=t");
	await expect(account.newPassword()).toBeVisible();
	expect(await violatedRules(page, "reset-password")).toEqual([]);
	await page.goto("/confirm-email#token=t");
	await expect(account.loginSubmit).toBeVisible();
	expect(await violatedRules(page, "confirm-email")).toEqual([]);
});

test("A-39: the privacy policy", async ({ page }) => {
	const app = new App(page);
	await page.goto("/privacy");
	await expect(app.heading("Privacy policy")).toBeVisible();
	expect(await violatedRules(page, "privacy")).toEqual([]);
});

test("Account page, signed-in view", async ({ page }) => {
	const account = new AccountPage(page);
	const user = await account.signUp("A11y account");
	await new App(page).goTo("Account");
	await account.expectWelcome(user.name);
	expect(await violatedRules(page, "account-signed-in")).toEqual([]);
});

test("Edit Target modal", async ({ page }) => {
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).goTo("Protocols");
	await protocols.expectOpen();
	await protocols.duplicate("Standard protocol");
	await protocols.edit("Standard protocol (copy)");
	await editor.expectOpen();
	await editor.editTarget("Shoulders");
	expect(await violatedRules(page, "edit-target")).toEqual([]);
	for (const tab of ["Icon", "Metrics", "Levels"]) {
		await editor.openTargetTab(tab);
		expect(await violatedRules(page, `edit-target, ${tab}`)).toEqual([]);
	}
	await editor.cancelTarget();
	await editor.openLibrary();
	// Few enough to be in sight together: axe can't measure the text of the ones that are scrolled out
	await editor.searchLibrary("Chest");
	await editor.tickReadyMade("Upper chest");
	expect(await violatedRules(page, "target-library")).toEqual([]);
});

test("A-14: Settings page", async ({ page }) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new SettingsPage(page).open();
	expect(await violatedRules(page, "settings")).toEqual([]);
});

test("A-14: Statistics page, with every day trained, on a computer and a phone", async ({
	page,
}) => {
	const statistics = new StatisticsPage(page);
	await statistics.openTrainedDaily();
	expect(await violatedRules(page, "statistics")).toEqual([]);
	await page.setViewportSize({ width: 360, height: 740 });
	await expect(statistics.section("By target")).toBeVisible();
	expect(await violatedRules(page, "statistics-phone")).toEqual([]);
});

test("Tracker page", async ({ page }) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	expect(await violatedRules(page, "tracker")).toEqual([]);
});

test("T-11: Tracker page, sync status panel of a guest", async ({ page }) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.syncStatus.click();
	await expect(tracker.syncStatus).toHaveAttribute("aria-expanded", "true");
	expect(await violatedRules(page, "tracker-sync-status")).toEqual([]);
});

test("T-11: Tracker page, sync status panel with Sync now", async ({ page }) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.signUp("A11y sync");
	await tracker.expectVisible();
	await account.expectSynced();
	await tracker.syncStatus.click();
	await expect(tracker.syncNow).toBeVisible();
	expect(await violatedRules(page, "tracker-sync-now")).toEqual([]);
});

test("A-14: Tracker page with entries", async ({ page }) => {
	const account = new AccountPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	// Every row in full: axe can't measure a name that is partly under the dates
	await page.setViewportSize({ width: 1280, height: 1200 });
	await account.goto();
	await account.continueAsGuest();
	await new TrackerPage(page).expectVisible();

	// Logs and plans on a done cell, a planned cell, both tails and an empty cell
	await days.open("Chest", -1);
	await modal.tapLevel("Hard");
	await modal.expectClosed();
	await days.open("Shoulders", 1);
	await modal.tapLevel("Medium");
	await modal.expectClosed();
	for (const [target, offset, level] of [
		["Chest", 0, null],
		["Back", 0, null],
		["Core", 0, "Medium"],
	]) {
		await days.open(target, offset);
		await modal.addLog();
		await modal.addPlan();
		if (level) await modal.tapLevel(level);
		else await modal.close();
		await modal.expectClosed();
	}
	for (const offset of [1, 2]) {
		await days.open("Shoulders", offset);
		await modal.addPlan();
		await modal.close();
		await modal.expectClosed();
	}
	await days.expectTail("Chest", 0, "done");
	await days.expectTail("Shoulders", 2, "planned");
	await days.expectLevel("Core", 0, "done");
	await days.expectLevel("Shoulders", 1, "planned");
	expect(await violatedRules(page, "tracker-entries")).toEqual([]);

	// The selected pill, its row's header and its date (T-16, T-17)
	await days.press("Core", 0);
	const selected = "standard-core > .pill__details";
	expect(await violatedRules(page, "tracker-selected", selected)).toEqual([]);
});

test("A-14: The quick bar's new line, level and note", async ({ page }) => {
	const account = new AccountPage(page);
	const days = new TrackerDays(page);
	const tracker = new TrackerPage(page);
	// Every row in full: axe can't measure a name that is partly under the dates
	await page.setViewportSize({ width: 1280, height: 1200 });
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.addEntry({ target: "Core", level: "Medium" });
	await days.press("Core", 0);
	const selected = "standard-core > .pill__details";
	await tracker.pressQuick(tracker.quickButton("Log/Plan"));
	expect(await violatedRules(page, "quick-bar-input", selected)).toEqual([]);
	await tracker.pressQuick(tracker.quickButton("Discard line"));
	await tracker.pressQuick(tracker.quickButton("Level"));
	expect(await violatedRules(page, "quick-bar-level", selected)).toEqual([]);
	await tracker.pressQuick(tracker.quickButton("Back"));
	await new Appearance(page).changeFromAnotherTab({
		theme: "sky",
		colorMode: "light",
		longPressSelected: "note",
	});
	await days.longPressKey("Core", 0);
	await expect(tracker.noteBox).toBeFocused();
	expect(await violatedRules(page, "quick-bar-note", selected)).toEqual([]);
});

test("#220: Entry modal, pick banner, confirmation and toast", async ({ page }) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.addEntry({ target: "Shoulders", level: "Medium" });
	await tracker.addEntry({ target: "Back", level: "Medium" });

	await days.open("Shoulders", 0);
	await modal.expectOpen("Edit entry");
	await modal.addLog();
	await modal.addPlan();
	expect(await violatedRules(page, "entry-modal")).toEqual([]);

	await modal.duplicate();
	await modal.expectPicking(true);
	expect(await violatedRules(page, "pick-banner")).toEqual([]);

	await days.press("Back", 0);
	await expect(modal.confirm).toBeVisible();
	expect(await violatedRules(page, "confirmation")).toEqual([]);
	await page.keyboard.press("Escape"); // back to picking
	await page.keyboard.press("Escape"); // back to the source's modal
	await modal.expectOpen("Edit entry");

	await modal.close();
	await modal.expectClosed();
	await days.clear("Shoulders", 0);
	await expect(modal.undoButton).toBeVisible();
	expect(await violatedRules(page, "toast")).toEqual([]);
	await expect(modal.undoButton).toBeVisible(); // it was there for every scan: the toast closes by itself
});

test("A-14: Entry modal with Custom's inputs, and with a planned level", async ({ page }) => {
	const account = new AccountPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await account.goto();
	await account.continueAsGuest();
	await new TrackerPage(page).expectVisible();

	await days.open("Shoulders", 1);
	await modal.openCustom();
	expect(await violatedRules(page, "entry-modal-custom")).toEqual([]);
	await modal.close();

	await days.open("Shoulders", 1);
	await modal.tapLevel("Medium");
	await modal.expectClosed();
	await days.open("Shoulders", 1);
	await modal.expectLevelState("Medium", "mixed");
	expect(await violatedRules(page, "entry-modal-planned")).toEqual([]);
});

test("Protocols page, private list", async ({ page }) => {
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).goTo("Protocols");
	await protocols.expectOpen();
	await protocols.expectListed("Standard protocol");
	expect(await violatedRules(page, "protocols-private")).toEqual([]);
});

test("Protocol editor, public list and preview modal", async ({ page }) => {
	const app = new App(page);
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);
	const protocolName = `A11y ${Date.now()}`;

	await account.signUp("A11y");
	await app.goTo("Protocols");
	await protocols.expectOpen();
	await protocols.duplicate("Standard protocol");
	await protocols.edit("Standard protocol (copy)");
	await editor.expectOpen();
	expect(await violatedRules(page, "protocol-editor")).toEqual([]);

	// Publish it so that the public list has a row
	await editor.rename(protocolName);
	await editor.save();
	await editor.openPublish();
	expect(await violatedRules(page, "publish-dialog")).toEqual([]);
	await editor.confirmPublish();
	await editor.expectPublished();
	await editor.done();
	await protocols.expectOpen();
	await protocols.openPublic();
	await protocols.expectPublicRow(protocolName, "A11y");
	await protocols.toggleOwn();
	expect(await violatedRules(page, "protocols-public")).toEqual([]);
	await protocols.toggleOwn();

	await protocols.view(protocolName);
	await protocols.preview().saveButton.waitFor();
	expect(await violatedRules(page, "protocol-preview")).toEqual([]);
});

test("#423: in forced colours a done level, a tail, the selected cell and today still show", async ({
	page,
}) => {
	await page.emulateMedia({ forcedColors: "active" });
	const account = new AccountPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await account.goto();
	await account.continueAsGuest();
	await new TrackerPage(page).expectVisible();
	await days.open("Chest", 0);
	await modal.tapLevel("Hard");
	await modal.expectClosed();
	await days.expectTail("Chest", 1, "done");
	await days.open("Chest", 2); // a tail on a cell with lines
	await modal.addPlan();
	await modal.close();

	await new Appearance(page).changeFromAnotherTab(COMBINATIONS[0]);
	await days.press("Core", 0);
	await days.expectOutlines({ done: ["Chest", 0], tail: ["Chest", 1], selected: ["Core", 0] });
	await days.expectOutlines({ done: ["Chest", 0], tail: ["Chest", 2], selected: ["Core", 0] });
	await days.press("Core", 0);
});

test("A-28, #423: a page opened from the navigation has its title read out, the first one doesn't", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const app = new App(page);
	await account.goto();
	await app.expectAnnounced("");
	await account.continueAsGuest();
	await new TrackerPage(page).expectVisible();
	await app.goTo("Statistics");
	await app.expectAnnounced("Statistics");
	await app.goTo("Tracker");
	await app.expectAnnounced("Tracker");
	await app.goTo("Account");
	await account.openRegisterForm();
	await app.expectAnnounced("Create account"); // the title changes on the same page
	await app.expectAnnounced(""); // it doesn't stay for a user who reads through the page
});
