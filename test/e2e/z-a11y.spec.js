// Accessibility scans (axe-core, WCAG 2.2 AA) of each core page: the pages the e2e core flows visit.
// Named z-… so it runs last: it publishes a protocol, and publish-browse.spec.js expects an empty public list (the specs
// share one database and run in file-name order).
import AxeBuilder from "@axe-core/playwright";

import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

// Known violations, by rule id. A page's test asserts its exact sorted list, so a new violation or a fixed one fails it.
// - color-contrast: https://github.com/Sebsterio/workout-optimizer/issues/114 (M4b, #85)
const COLOR_CONTRAST = "color-contrast"; // #114

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// axe fetches the page's stylesheets (Google Fonts included) from inside the page, which the app's CSP
// (connect-src 'self') rightly blocks. These scans check accessibility, not the CSP, so they bypass it; every other
// spec runs with the CSP enforced.
test.use({ bypassCSP: true });

// Scans the page as it is and returns the violated rule ids (sorted, one entry per rule).
async function violatedRules(page, label) {
	const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
	for (const v of violations) {
		console.log(
			`AXE ${label} | ${v.id} | ${v.impact} | ${v.nodes.length} nodes | ${v.nodes[0].target.join(" ")} | ${v.help}`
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
	expect(await violatedRules(page, "account-register")).toEqual([COLOR_CONTRAST]);
});

test("Account page, login form", async ({ page }) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.logIn.click();
	await expect(account.loginSubmit).toBeVisible();
	expect(await violatedRules(page, "account-login")).toEqual([COLOR_CONTRAST]);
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
	await editor.editTarget("arms");
	expect(await violatedRules(page, "edit-target")).toEqual([COLOR_CONTRAST]);
});

test("Tracker page", async ({ page }) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	expect(await violatedRules(page, "tracker")).toEqual([]);
});

test("#220: Entry modal, pick banner, confirmation and toast", async ({ page }) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.addEntry({ target: "arms", level: "Medium" });
	await tracker.addEntry({ target: "back", level: "Medium" });

	await days.open("arms", 0);
	await modal.expectOpen("Edit entry");
	await modal.addLog();
	await modal.addPlan();
	expect(await violatedRules(page, "entry-modal")).toEqual([COLOR_CONTRAST]);

	await modal.duplicate();
	await modal.expectPicking(true);
	expect(await violatedRules(page, "pick-banner")).toEqual([COLOR_CONTRAST]);

	await days.open("back", 0);
	await expect(modal.confirm).toBeVisible();
	expect(await violatedRules(page, "confirmation")).toEqual([]);
	await page.keyboard.press("Escape"); // back to picking
	await page.keyboard.press("Escape"); // back to the source's modal
	await modal.expectOpen("Edit entry");

	await modal.deleteButton.click();
	await expect(modal.undoButton).toBeVisible();
	expect(await violatedRules(page, "toast")).toEqual([]);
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
	expect(await violatedRules(page, "protocol-editor")).toEqual([COLOR_CONTRAST]);

	// Publish it so that the public list has a row
	await editor.rename(protocolName);
	await editor.save();
	await editor.publish();
	await editor.expectPublished();
	await editor.done();
	await protocols.expectOpen();
	await protocols.openPublic();
	await protocols.expectPublicRow(protocolName, "A11y");
	expect(await violatedRules(page, "protocols-public")).toEqual([COLOR_CONTRAST]);

	await protocols.view(protocolName);
	await protocols.preview().saveButton.waitFor();
	expect(await violatedRules(page, "protocol-preview")).toEqual([COLOR_CONTRAST]);
});
