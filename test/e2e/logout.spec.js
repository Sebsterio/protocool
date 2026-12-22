import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { ApiLog } from "./pages/network.js";
import { TrackerPage } from "./pages/tracker.js";

test("log out clears the session and local data; continuing as a guest afterwards starts empty", async ({
	page,
}) => {
	const api = new ApiLog(page);
	const app = new App(page);
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);

	await account.signUp("Leaver");
	await tracker.addEntry({ target: "chest", level: "Light" });
	await tracker.expectEntry("chest");
	await account.expectSynced();
	// The device holds the starter protocol and the entry
	expect(await account.localCounts()).toMatchObject({ protocols: 1, entries: 1 });

	await app.goTo("Account");
	const requestsBefore = api.requests.length;
	await account.logOut();

	// Back to the three choices and no header. Everything was sent, so logging out only syncs once more (nothing to
	// push), ends the session on the server and asks for nothing else
	await account.expectChoices();
	await app.expectHeaderGone();
	expect((await api.waitFor("POST", "/api/auth/sign-out")).status).toBe(200);
	const paths = api.requests.slice(requestsBefore).map((r) => `${r.method} ${r.path}`);
	expect(paths.at(-1)).toBe("POST /api/auth/sign-out");
	expect(paths.filter((p) => p !== "POST /api/sync")).toEqual(["POST /api/auth/sign-out"]);
	// The database was cleared: only the starter protocol is back, no entry, no mode chosen yet
	expect(await account.localCounts()).toMatchObject({ protocols: 1, entries: 0, settings: 1 });
	expect((await account.localData()).tables.meta.map((m) => m.key)).not.toContain("mode");

	// Reload: still logged out
	await page.reload();
	await account.expectChoices();
	await app.expectHeaderGone();

	// Guest mode starts from a clean slate
	// The URL is still /account, so guest mode opens on the Account page; go to the tracker from there
	await account.continueAsGuest();
	await app.expectHeaderVisible();
	await app.goTo("Tracker");
	await tracker.expectVisible();
	await tracker.expectNoEntry("chest");
	await expect(tracker.activityCount()).toHaveCount(0);
});
