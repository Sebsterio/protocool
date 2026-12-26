import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { ApiLog } from "./pages/network.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { TrackerPage } from "./pages/tracker.js";

test("sign up, sync an entry, reload, and see it from a second browser", async ({
	page,
	newContext,
	watch,
}) => {
	const stamp = Date.now();
	const user = {
		name: `Sync ${stamp}`,
		email: `sync-${stamp}@example.com`,
		password: "secret-pass-1",
	};

	const api = new ApiLog(page);
	const app = new App(page);
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);

	// A fresh load checks for a session
	await account.goto();
	await account.expectChoices();
	// Better Auth answers 200 with a null body when there is no session (it was a 401 before step 8)
	expect((await api.waitFor("GET", "/api/auth/get-session")).status).toBe(200);

	// Register
	await account.register(user);
	// Registering lands on the tracker
	await tracker.expectVisible();
	await account.expectSynced();
	await app.goTo("Account");
	await account.expectWelcome(user.name);
	expect((await api.waitFor("POST", "/api/auth/sign-up/email")).status).toBe(200);
	// The device's data is synced in one call (ADR 0020)
	expect((await api.waitFor("POST", "/api/sync")).status).toBe(200);

	// An entry made signed in is sent to the server by the sync service, a moment after it is saved
	await app.goTo("Tracker");
	await tracker.expectVisible();
	await tracker.addEntry({ target: "Shoulders", level: "Hard" });
	await tracker.expectEntry("Shoulders");
	expect((await api.waitForPush((c) => c.type === "entry")).status).toBe(200);
	await account.expectSynced();
	expect(
		api
			.pushed()
			.filter((c) => c.type === "entry")
			.map((c) => c.data.targetId)
	).toEqual(["standard-shoulders"]);

	// Reload: the session is restored from its cookie, the entry is still there and the sync runs again
	const beforeReload = api.mark();
	await page.reload();
	await tracker.expectVisible();
	await tracker.expectEntry("Shoulders");
	expect((await api.waitFor("POST", "/api/sync", { after: beforeReload })).status).toBe(200);
	await account.expectSynced();
	expect(
		api.entries
			.filter((e) => e.method === "GET" && e.path === "/api/auth/get-session")
			.map((e) => e.status)
	).toEqual([200, 200]);

	// A second, fresh browser context logs in with the same account
	const second = await newContext();
	try {
		const page2 = await second.newPage();
		watch(page2);
		const api2 = new ApiLog(page2);
		const app2 = new App(page2);
		const account2 = new AccountPage(page2);
		const tracker2 = new TrackerPage(page2);

		await account2.goto();
		await account2.login(user);
		await tracker2.expectVisible();
		expect((await api2.waitFor("POST", "/api/auth/sign-in/email")).status).toBe(200);

		await tracker2.expectEntry("Shoulders");
		await account2.expectSynced();
		await app2.goTo("Account");
		await account2.expectWelcome(user.name);
	} finally {
		await second.close();
	}
});

// #42 (https://github.com/Sebsterio/protocool/issues/42, superseded by per-record sync in M4 step 10): a protocol
// made as a guest used to be lost when registering, because the update of a protocol with no remote copy rejected on 404
// before the fallback to creating it. Every protocol is a record now, and registering uploads them all.
test("registering after editing as a guest uploads the edited protocol, and it is there on a second browser", async ({
	page,
	newContext,
	watch,
}) => {
	const stamp = Date.now();
	const user = {
		name: `Late ${stamp}`,
		email: `late-${stamp}@example.com`,
		password: "secret-pass-2",
	};
	const copyName = `Offline copy ${stamp}`;

	const api = new ApiLog(page);
	const app = new App(page);
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);

	await account.goto();
	await account.continueAsGuest();
	await app.goTo("Protocols");
	await protocols.expectOpen();
	await protocols.duplicate("Standard protocol");
	await protocols.expectListed("Standard protocol (copy)");
	await protocols.edit("Standard protocol (copy)");
	await editor.expectOpen();
	await editor.rename(copyName);
	await editor.save();
	await editor.done();
	await protocols.expectListed(copyName);
	// Guest mode never talks to the sync endpoint
	expect(api.requestedPaths("/api/sync")).toEqual([]);

	await app.goTo("Account");
	await account.register(user);
	expect((await api.waitFor("POST", "/api/auth/sign-up/email")).status).toBe(200);
	expect((await api.waitFor("POST", "/api/sync")).status).toBe(200);
	await new TrackerPage(page).expectVisible(); // A-30
	await app.goTo("Account");
	await account.expectWelcome(user.name);
	await expect(app.alertText()).toHaveCount(0);
	// Everything that was on the device went up: the edited copy among it
	expect(
		(await api.waitForPush((c) => c.type === "protocol" && c.data?.name === copyName)).status
	).toBe(200);

	// A second browser signs in and has the protocol
	const second = await newContext();
	try {
		const page2 = await second.newPage();
		watch(page2);
		const app2 = new App(page2);
		const account2 = new AccountPage(page2);
		const protocols2 = new ProtocolsPage(page2);

		await account2.goto();
		await account2.login(user);
		await app2.expectHeaderVisible();
		await app2.goTo("Protocols");
		await protocols2.expectOpen();
		await protocols2.expectListed(copyName);
		await protocols2.expectListed("Standard protocol");
	} finally {
		await second.close();
	}
});

// M4 step 10 (#96, Done when): the same account on two browsers shows the same protocol and entries, and an edit made
// on one reaches the other.
test("two browsers: the same protocol and entries after signing in, and an edit on B reaches A", async ({
	page,
	newContext,
	watch,
}) => {
	const stamp = Date.now();
	const protocolName = `Pair ${stamp}`;
	const renamed = `Pair renamed ${stamp}`;

	const app = new App(page);
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);
	const tracker = new TrackerPage(page);

	// Browser A: sign up, make a protocol the current one, log two entries
	const user = await account.signUp("Pair");
	await app.goTo("Protocols");
	await protocols.expectOpen();
	await protocols.duplicate("Standard protocol");
	await protocols.edit("Standard protocol (copy)");
	await editor.expectOpen();
	await editor.rename(protocolName);
	await editor.save();
	await editor.done();
	await protocols.activate(protocolName);
	await protocols.expectActivated(protocolName);
	await app.goTo("Tracker");
	await tracker.expectVisible();
	await tracker.addEntry({ target: "Shoulders", level: "Hard" });
	await tracker.addEntry({ target: "Chest", level: "Light" });
	await account.expectSynced();

	// Browser B: a second context signs in and reloads
	const second = await newContext();
	try {
		const pageB = await second.newPage();
		watch(pageB);
		const appB = new App(pageB);
		const accountB = new AccountPage(pageB);
		const protocolsB = new ProtocolsPage(pageB);
		const editorB = new ProtocolEditor(pageB);
		const trackerB = new TrackerPage(pageB);

		await accountB.goto();
		await accountB.login(user);
		await trackerB.expectVisible();
		await accountB.expectSynced();
		await pageB.reload();
		await trackerB.expectVisible();

		// The same entries (the reload shows them from B's own database)...
		await trackerB.expectEntry("Shoulders");
		await trackerB.expectEntry("Chest");
		await trackerB.expectNoEntry("Back");
		await expect(trackerB.activityCount()).toHaveCount(2);
		// ... and the same protocol, still the current one
		await appB.goTo("Protocols");
		await protocolsB.expectOpen();
		await protocolsB.expectListed(protocolName);
		await protocolsB.expectListed("Standard protocol");
		await protocolsB.expectActivated(protocolName);

		// An edit on B: rename the protocol and log a third entry
		await protocolsB.edit(protocolName);
		await editorB.expectOpen();
		await editorB.rename(renamed);
		await editorB.save();
		await editorB.done();
		await appB.goTo("Tracker");
		await trackerB.expectVisible();
		await trackerB.addEntry({ target: "Back", level: "Medium" });
		await accountB.expectSynced();

		// A picks it up when the browser comes back online (the sync's trigger), without a reload
		await page.evaluate(() => globalThis.dispatchEvent(new Event("online")));
		await tracker.expectEntry("Back");
		await expect(tracker.activityCount()).toHaveCount(3);
		await app.goTo("Protocols");
		await protocols.expectOpen();
		await protocols.expectListed(renamed);
		await protocols.expectListed(protocolName, 0);

		// and A keeps all of it after a reload
		await page.reload();
		await app.goTo("Tracker");
		await tracker.expectVisible();
		await expect(tracker.activityCount()).toHaveCount(3);
	} finally {
		await second.close();
	}
});
