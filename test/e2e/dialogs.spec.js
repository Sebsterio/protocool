// What every dialog does with the keyboard (A-8, #220), in a real browser: jsdom doesn't implement `inert`.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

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

	await editor.editTarget("arms");
	await app.expectTabStaysIn(editor.targetDialog());
	await page.keyboard.press("Escape");
	await expect(editor.targetDialog()).toHaveCount(0);
	await expect(editor.editButton("arms")).toBeFocused();

	// The row goes, and the focus stays in the page
	await editor.archiveTarget("arms");
	await app.expectFocusInPage();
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
	await page.setViewportSize({ width: 320, height: 256 }); // 1280 x 1024 at 400%
	await page.getByRole("button", { name: "Delete", exact: true }).last().click();
	const buttons = page.getByRole("alertdialog").getByRole("button");
	await expect(buttons).toHaveCount(3);
	for (const button of await buttons.all()) await button.click({ trial: true, timeout: 5000 });
});

test("M-17: on a phone, the Delete toast doesn't cover the next entry's buttons", async ({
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
	await tracker.addEntry({ target: "arms", level: "Medium" });
	await days.open("arms", 0);
	await modal.delete();
	await days.open("chest", 0);
	await modal.addLog();
	await modal.addLog();
	const save = page.getByRole("dialog").getByRole("button", { name: "Save", exact: true });
	await save.click({ trial: true, timeout: 5000 });
	await expect(modal.undoButton).toBeVisible(); // the toast was there all along
});
