// The alert while a dialog is open (#211, step 5): above the dialog, and dismissed without closing it. The component
// tests (await-commit.test.jsx) have no layout, so what covers what is tested here.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

for (const [screen, viewport] of [
	["a wide screen", { width: 1280, height: 800 }],
	["a phone", { width: 360, height: 640 }],
]) {
	test(`#211: on ${screen}, the alert over a dialog can be read and dismissed, and the draft stays`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		const app = new App(page);
		const account = new AccountPage(page);
		const editor = new ProtocolEditor(page);
		await account.goto();
		await account.continueAsGuest();
		await app.expectHeaderVisible();
		await editor.goto("standard");
		await editor.expectOpen();

		// A save that is refused: the name is another target's (P-25)
		await editor.editTarget("arms");
		await editor.targetName().fill("back");
		await editor.targetSaveButton.click();
		await expect(app.announcement()).toBeVisible();
		await app.expectAlertOnTop();

		// With the pointer, where the X used to be under the dialog's backdrop, whose click closes the dialog
		await app.dismissAlertButton().click();
		await expect(app.alertText()).toHaveCount(0);
		await expect(editor.targetName()).toHaveValue("back");

		// With the keyboard; the focus then returns to the dialog
		await editor.targetSaveButton.click();
		await app.expectAlertOnTop();
		await app.tabToDismissAlert();
		await page.keyboard.press("Enter");
		await expect(app.alertText()).toHaveCount(0);
		await expect(editor.targetName()).toHaveValue("back");
		await expect(editor.targetDialog()).toBeFocused();

		// The draft can still be fixed and saved
		await editor.targetName().fill("biceps");
		await editor.saveTarget();
		await expect(editor.targetRow("biceps")).toHaveCount(1);
	});
}

test("M-17, A-4: on a phone, the Delete toast doesn't cover the alert over a dialog", async ({
	page,
}) => {
	await page.setViewportSize({ width: 360, height: 740 });
	const app = new App(page);
	const account = new AccountPage(page);
	const editor = new ProtocolEditor(page);
	const tracker = new TrackerPage(page);
	const modal = new EntryModal(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.addEntry({ target: "arms", level: "Medium" });
	await new TrackerDays(page).open("arms", 0);
	await modal.delete();
	await tracker.target("arms").click();
	await editor.targetName().fill("back");
	await editor.targetSaveButton.click();
	await expect(app.announcement()).toBeVisible();
	await app.expectAlertOnTop();
	await app.dismissAlertButton().click({ trial: true, timeout: 5000 });
	await modal.undoButton.click({ trial: true, timeout: 5000 }); // the toast is still there, and usable
});
