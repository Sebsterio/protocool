// One browser profile, two accounts (#222): a tab still works for Ann while the browser's session is Bob's by now. Her work
// must not reach his account, go out under his name, or end his session, and it must not get lost either.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { ApiLog } from "./pages/network.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { createUser, replaceSession, sessionUserId } from "./pages/session.js";
import { TrackerPage } from "./pages/tracker.js";

const NOTHING_DONE = "Nothing was done: the account in this browser changed in another tab.";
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
	await tracker.expectSync("synced");

	await replaceSession(context, baseURL, bob);
	await tracker.addEntry({ target: "chest", level: "Light" });

	// The tab says why it stopped, and keeps the entry and its place in the outbox
	await expect(app.alertText()).toContainText("signed in to another account now");
	expect(api.entries.filter((e) => e.path === "/api/sync").at(-1).status).toBe(409);
	await tracker.expectEntry("chest");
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
	await trackerB.expectSync("synced");
	expect(await accountB.localCounts()).toMatchObject({ entries: 0 });

	// Ann signs in again: her entry is sent, to her account
	await app.goTo("Account");
	await account.login(ann);
	await account.expectWelcome(ann.name);
	await expect.poll(async () => (await account.localData()).tables.outbox).toEqual([]);
	const answers = api.entries
		.filter((e) => e.path === "/api/sync" && JSON.parse(e.body).changes.some(isEntry))
		.map((e) => e.status);
	expect(answers).toEqual([409, 200]);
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

	await replaceSession(context, baseURL, bob);
	await editor.publish();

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
	await tracker.addEntry({ target: "chest", level: "Light" });
	await tracker.expectSync("synced");
	await app.goTo("Account");

	await replaceSession(context, baseURL, bob);
	await account.logOut();

	await expect(app.alertText()).toHaveText(NOTHING_DONE);
	expect(await sessionUserId(context)).toBe(bob.id);
	expect(await account.localCounts()).toMatchObject({ entries: 1 });
});
