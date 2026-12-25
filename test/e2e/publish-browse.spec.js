import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { ApiLog } from "./pages/network.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";

// These tests share the server's database and the first one needs it to hold no public protocol yet, so they run
// in this order and nothing else in the suite publishes. Every run starts a fresh server with an empty database
// (playwright.config.mjs doesn't reuse one).
test.describe.configure({ mode: "serial" });

test("P-11: the public list before anything is published: the API answers 200 with an empty list and no alert shows", async ({
	page,
}) => {
	const api = new ApiLog(page);
	const app = new App(page);
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);

	await account.goto();
	await account.continueAsGuest();
	await app.goTo("Protocols");
	await protocols.expectOpen();
	await protocols.openPublic();

	expect((await api.waitFor("GET", "/api/library/summaries")).status).toBe(200);
	await protocols.expectNoRows();
	await expect(protocols.moreButton()).toHaveCount(0);
	// An empty library is not an error
	await expect(app.alertText()).toHaveCount(0);
});

test("P-9, P-12, P-13, P-31: publish a protocol, find it under Public with its author, view it and save it", async ({
	page,
}) => {
	const stamp = Date.now();
	const protocolName = `Published ${stamp}`;

	const api = new ApiLog(page);
	const app = new App(page);
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);

	const user = await account.signUp("Author");
	await app.goTo("Protocols");
	await protocols.expectOpen();

	// Make a private copy under a unique name and publish it
	await protocols.duplicate("Standard protocol");
	await protocols.edit("Standard protocol (copy)");
	await editor.expectOpen();
	await editor.rename(protocolName);
	await editor.save();

	// Publishing needs a session: the button is there because the user is signed in (#121)
	await editor.publish();
	await editor.expectPublished();
	expect((await api.waitFor("POST", "/api/library")).status).toBe(201);

	// Public list: name and author (the registered user's name)
	await editor.done();
	await protocols.expectOpen();
	await protocols.openPublic();
	await protocols.expectPublicRow(protocolName, user.name);

	// View opens a preview with Back / Save / Activate
	await protocols.view(protocolName);
	const preview = protocols.preview();
	await expect(preview.title).toHaveText(protocolName);
	await expect(preview.saveButton).toHaveText("Save");
	await expect(preview.activateButton).toHaveText("Activate");

	// Save adds it to the private list
	await preview.save();
	await expect(preview.root).toHaveCount(0);
	await protocols.openPrivate();
	// Two rows share the name: the author's private original and the saved library copy (a separate protocol, saved
	// under the library copy's id)
	await protocols.expectListed(protocolName, 2);

	// Activate leads to the private list in place of the public one, so Back reaches the page before it (A-22)
	await protocols.openPublic();
	await protocols.view(protocolName);
	await app.expectDialogStep();
	await preview.activateButton.click();
	await expect(preview.root).toHaveCount(0);
	await expect(protocols.privateTab).toHaveAttribute("aria-pressed", "true");
	await page.goBack();
	await expect(protocols.heading).toHaveCount(0);
});

test("P-36: update a published protocol, see the new version in the library, and unpublish it", async ({
	page,
}) => {
	const name = `Mine ${Date.now()}`;
	const account = new AccountPage(page);
	const app = new App(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);

	const user = await account.signUp("Author");
	await app.goTo("Protocols");
	await protocols.edit("Standard protocol");
	await editor.rename(name);
	await editor.save();
	await editor.publish();
	await editor.expectPublished();
	await editor.rename(`${name} v2`);
	await editor.save();
	await editor.update();

	await editor.done();
	await protocols.openPublic();
	await protocols.expectPublicRow(`${name} v2`, user.name);
	await protocols.expectListed(name, 0);
	await protocols.unpublish(`${name} v2`);
	await protocols.expectListed(`${name} v2`, 0);
	await protocols.openPrivate();
	await protocols.expectListed(`${name} v2`);
});
