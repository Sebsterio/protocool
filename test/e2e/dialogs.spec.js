// What every dialog does with the keyboard (A-8, #220), in a real browser: jsdom doesn't implement `inert`.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

test("#374: the focus stays in the page when the button that had it gets disabled", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).goTo("Protocols");
	await protocols.duplicate("Standard protocol");
	await protocols.activateByKeyboard("Standard protocol (copy)");
	await protocols.expectActivated("Standard protocol (copy)");
	await new App(page).expectFocusInPage();
});

test("A-8: Tab can't reach the page behind a dialog, and Escape gives the focus back", async ({
	page,
}) => {
	const app = new App(page);
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);
	await account.goto();
	await account.continueAsGuest();
	await app.goTo("Protocols");
	await protocols.duplicate("Standard protocol");
	await protocols.edit("Standard protocol (copy)");
	await editor.expectOpen();

	await editor.editTarget("Shoulders");
	await app.expectTabStaysIn(editor.targetDialog());
	await page.keyboard.press("Escape");
	await expect(editor.targetDialog()).toHaveCount(0);
	await expect(editor.editButton("Shoulders")).toBeFocused();

	// The row goes, and the focus stays in the page
	await editor.archiveTarget("Shoulders");
	await app.expectFocusInPage();
});

test("A-22: Done right after the target editor closed leaves the page", async ({ page }) => {
	const app = new App(page);
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);
	await account.goto();
	await account.continueAsGuest();
	await app.goTo("Protocols");
	await protocols.duplicate("Standard protocol");
	await protocols.edit("Standard protocol (copy)");
	await editor.expectOpen();
	await page.goto(page.url()); // with nothing to go back to, Done opens the list
	await editor.expectOpen();
	await editor.editTarget("Shoulders");
	await editor.cancelTargetAndDone();
	await protocols.expectOpen();
	await app.expectNoDialogStep();
	await protocols.expectOpen();
});

test("D-3, P-6: every button of a confirmation can be reached on a very small screen", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).goTo("Protocols");
	await protocols.duplicate("Standard protocol");
	await page.setViewportSize({ width: 320, height: 200 }); // 1280 x 800 at 400%
	await protocols.expectDeleteChoicesReachable("Standard protocol (copy)");
});

for (const width of [320, 360])
	test(`M-28: on a phone ${width} px wide, the Saved toast and its buttons fit`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		const modal = new EntryModal(page);
		const account = new AccountPage(page);
		await page.setViewportSize({ width, height: 568 });
		await account.goto();
		await account.continueAsGuest();
		await tracker.expectVisible();
		await tracker.addEntry({ target: "Chest", level: "Medium" });
		for (const button of [modal.undoButton, modal.dismissButton, modal.hideToastButton]) {
			await expect(button).toBeInViewport({ ratio: 1 });
			const { height } = await button.boundingBox();
			expect(height).toBeGreaterThanOrEqual(44);
		}
		const { height } = await modal.toast.boundingBox();
		expect(height).toBeLessThan(130); // the text on one line, the buttons on another
		await modal.undo();
		await expect(modal.toast).toHaveCount(0);
	});

test("M-17: on a phone, the toast of Clear doesn't cover the next entry's buttons", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	const account = new AccountPage(page);
	await page.setViewportSize({ width: 360, height: 740 });
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.addEntry({ target: "Shoulders", level: "Medium" });
	await days.clear("Shoulders", 0);
	await days.open("Chest", 0);
	await modal.addLog();
	await modal.addLog();
	await modal.doneButton.click({ trial: true, timeout: 5000 });
	await expect(modal.undoButton).toBeVisible(); // the toast was there all along
});
