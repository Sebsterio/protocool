// One browser profile, two accounts (#222): a tab still works for Ann while the browser's session is Bob's by now. Her work
// must not reach his account, go out under his name, or end his session, and it must not get lost either.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ApiLog } from "./pages/network.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { createUser, replaceSession, sessionUserId } from "./pages/session.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

const NOTHING_DONE = "Nothing was done: the account in this browser changed in another tab.";
const NOTHING_SAVED = "Nothing was saved: the data on this device was cleared in another tab.";
const isEntry = (change) => change.type === "entry";

test("#222: a stale tab's sync is refused: the new session's account gets nothing, and signing in again sends it", async ({
	page,
	context,
	request,
	baseURL,
	newContext,
	watch,
}) => {
	const api = new ApiLog(page);
	const app = new App(page);
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const bob = await createUser(request, baseURL, "Bob");
	const ann = await account.signUp("Ann");
	await account.expectSynced();

	await replaceSession(context, baseURL, bob);
	await tracker.addEntry({ target: "Chest", level: "Light" });

	// The tab says why it stopped, and keeps the entry and its place in the outbox
	await expect(app.alertText()).toContainText("signed in to another account now");
	expect(api.last("POST", "/api/sync")?.status).toBe(409);
	await tracker.expectEntry("Chest");
	const { tables } = await account.localData();
	expect(tables.outbox.map((row) => row.type)).toEqual(["entry"]);

	// Bob's account, seen from a browser of his own
	const other = await newContext();
	const pageB = await other.newPage();
	watch(pageB);
	const trackerB = new TrackerPage(pageB);
	const accountB = new AccountPage(pageB);
	await accountB.goto();
	await accountB.login(bob);
	await trackerB.expectVisible();
	await accountB.expectSynced();
	expect(await accountB.localCounts()).toMatchObject({ entries: 0 });

	// A pull may be refused while the editor still holds the entry (M-29). No stale push can have accepted it.
	const entrySyncs = () =>
		api.entries
			.filter(
				(e) =>
					e.method === "POST" && e.path === "/api/sync" && JSON.parse(e.body).changes.some(isEntry)
			)
			.map((e) => e.status);
	expect(entrySyncs().filter((status) => status !== 409)).toEqual([]);

	// Ann signs in again: her entry is sent, to her account
	await app.goTo("Account");
	await account.login(ann);
	await tracker.expectVisible(); // A-30
	await app.goTo("Account");
	await account.expectWelcome(ann.name);
	await expect.poll(async () => (await account.localData()).tables.outbox).toEqual([]);
	expect(entrySyncs().filter((status) => status !== 409)).toEqual([200]);
});

test("#222: a stale tab can't publish under the new session's name", async ({
	page,
	context,
	request,
	baseURL,
	watch,
}) => {
	const account = new AccountPage(page);
	const bob = await createUser(request, baseURL, "Bob");
	await account.signUp("Ann");

	const second = await context.newPage();
	watch(second);
	const app = new App(second);
	const protocols = new ProtocolsPage(second);
	const editor = new ProtocolEditor(second);
	await new AccountPage(second).goto();
	await app.goTo("Protocols");
	await protocols.edit("Standard protocol");
	await editor.expectOpen();

	// While it asks: a press after the change is refused before there is a question (P-36)
	await editor.openPublish();
	await replaceSession(context, baseURL, bob);
	await editor.confirmPublish();

	await expect(app.alertText()).toHaveText(NOTHING_DONE);
	const library = await (await request.get("/api/library")).json();
	expect(library.filter((copy) => copy.author === bob.name)).toEqual([]);
});

test("#222: a stale tab's Log out neither ends the new session nor clears the device", async ({
	page,
	context,
	request,
	baseURL,
}) => {
	const app = new App(page);
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const bob = await createUser(request, baseURL, "Bob");
	await account.signUp("Ann");
	await tracker.addEntry({ target: "Chest", level: "Light" });
	await account.expectSynced();
	await app.goTo("Account");

	await replaceSession(context, baseURL, bob);
	await account.logOut();

	await expect(app.alertText()).toHaveText(NOTHING_DONE);
	expect(await sessionUserId(context)).toBe(bob.id);
	expect(await account.localCounts()).toMatchObject({ entries: 1 });
});

// The whole change, through the UI of the first tab: Ann logs out and Bob signs in, while the second tab has Ann's work open
test.describe("Ann logs out in one tab and Bob signs in", () => {
	const CLEARED = /The data on this device was cleared in another tab/;

	const setUp = async ({ page, context, request, baseURL, watch }, { isUnaware = false } = {}) => {
		const first = {
			app: new App(page),
			account: new AccountPage(page),
			tracker: new TrackerPage(page),
		};
		const bob = await createUser(request, baseURL, "Bob");
		await first.account.signUp("Ann");
		await first.tracker.addEntry({ target: "Chest", level: "Light" });
		await first.account.expectSynced();

		const other = await context.newPage();
		watch(other);
		// The database tells other tabs about its changes on a BroadcastChannel. Without it this tab hears nothing, like one
		// that the browser has put to sleep
		if (isUnaware)
			await other.addInitScript(() => {
				globalThis.BroadcastChannel = class extends EventTarget {
					postMessage() {}
					close() {}
				};
			});
		const second = {
			app: new App(other),
			account: new AccountPage(other),
			tracker: new TrackerPage(other),
			days: new TrackerDays(other),
			modal: new EntryModal(other),
		};
		await second.account.goto();
		await second.tracker.expectVisible();
		const change = async () => {
			await first.app.goTo("Account");
			await first.account.logOut();
			await first.account.expectChoices();
			await first.account.login(bob);
			await first.tracker.expectVisible(); // A-30
			await first.app.goTo("Account");
			await first.account.expectWelcome(bob.name);
		};
		return { second, bob, change };
	};

	/** Bob's data has none of Ann's work: on this device, and on the server, as a browser of his own shows. */
	const expectNothingOfAnn = async ({ account, bob, newContext, watch }) => {
		expect(await account.localCounts()).toMatchObject({ entries: 0 });
		const pageB = await (await newContext()).newPage();
		watch(pageB);
		const accountB = new AccountPage(pageB);
		const trackerB = new TrackerPage(pageB);
		await accountB.goto();
		await accountB.login(bob);
		await trackerB.expectVisible();
		await accountB.expectSynced();
		expect(await accountB.localCounts()).toMatchObject({ entries: 0, protocols: 1 });
	};

	test("#222: an open entry closes with its draft, and the tab becomes Bob's", async ({
		page,
		context,
		request,
		baseURL,
		newContext,
		watch,
	}) => {
		const { second, bob, change } = await setUp({ page, context, request, baseURL, watch });
		await second.days.open("Chest", 0);
		await expect(second.modal.dialog).toBeVisible();
		await change();

		await expect(second.app.alertText()).toHaveText(CLEARED);
		await second.modal.expectClosed();
		await second.app.goTo("Account");
		await second.account.expectWelcome(bob.name);
		await expectNothingOfAnn({ account: second.account, bob, newContext, watch });
	});

	test("#222: a tab that hasn't noticed can't save an entry into Bob's data or log him out", async ({
		page,
		context,
		request,
		baseURL,
		newContext,
		watch,
	}) => {
		const { second, bob, change } = await setUp(
			{ page, context, request, baseURL, watch },
			{ isUnaware: true }
		);
		await change();

		await second.days.open("Shoulders", 0);
		await second.modal.tapLevel("Light");
		await expect(second.modal.saveFailed).toContainText(NOTHING_SAVED);
		await second.modal.closeWithoutSaving();
		await second.modal.expectClosed();

		await second.app.goTo("Account");
		await second.account.logOut();
		await expect(second.app.alertText()).toHaveText(NOTHING_DONE);
		expect(await sessionUserId(context)).toBe(bob.id);
		await expectNothingOfAnn({ account: second.account, bob, newContext, watch });
	});
});
