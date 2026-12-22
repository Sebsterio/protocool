import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { NotFound } from "./pages/not-found.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";

// #54 (https://github.com/Sebsterio/protocool/issues/54): the editor with no protocol selected used to crash
// the page. The protocol id is in the URL now, so the old /edit-program URL redirects to the Protocols page and an
// unknown id shows the not-found view.

async function startAsGuest(page) {
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).expectHeaderVisible();
}

test("A-3: #54: /edit-program with no protocol selected redirects to the Protocols page", async ({
	page,
}) => {
	await startAsGuest(page);

	// A full page load, so nothing has selected a protocol to edit
	await new ProtocolEditor(page).gotoLegacy();

	await new ProtocolsPage(page).expectOpen();
	await new ProtocolEditor(page).expectNotRendered();
});

test("A-2: an unknown protocol id shows the not-found view instead of the editor", async ({
	page,
}) => {
	await startAsGuest(page);

	await new ProtocolEditor(page).goto(`no-such-protocol-${Date.now()}`);

	const notFound = new NotFound(page);
	await notFound.expectShown();
	await expect(notFound.homeLink).toBeVisible();
	await new ProtocolEditor(page).expectNotRendered();
	// The header stays, so the user can navigate away
	await new App(page).expectHeaderVisible();
});
