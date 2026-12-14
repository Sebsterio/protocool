// What every dialog does with the keyboard (A-8, #220), in a real browser: jsdom doesn't implement `inert`.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";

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
