import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { ApiLog } from "./pages/network.js";
import { TrackerPage } from "./pages/tracker.js";

test("A-6: guest: an entry survives a reload and no sync request is made", async ({ page }) => {
	const api = new ApiLog(page);
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);

	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.expectSync("disabled");
	await tracker.expectNoEntry("arms");

	await tracker.addEntry({ target: "arms", level: "Medium" });
	await tracker.expectEntry("arms");
	await expect(tracker.activityCount()).toHaveCount(1);

	await page.reload();
	await tracker.expectVisible();
	await tracker.expectEntry("arms");
	await tracker.expectSync("disabled");

	// Only the session lookup goes to the server; nothing is synced
	expect(api.requestedPaths("/api/sync")).toEqual([]);
	expect(api.requestedPaths("/api/").filter((p) => p !== "GET /api/auth/get-session")).toEqual([]);
	// The entry lives in IndexedDB, not in localStorage
	expect(await account.localCounts()).toMatchObject({ entries: 1 });
	expect(await account.storage()).toEqual({ local: {}, session: {} });
});

test("A-9: leaving guest mode deletes the data, after a confirmation", async ({ page }) => {
	const api = new ApiLog(page);
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.addEntry({ target: "arms", level: "Medium" });
	await tracker.expectEntry("arms");

	await account.open("Account");
	await account.leaveGuestButton.click();
	await account.cancelLeaveButton.click();
	await expect(account.leaveDialog).toHaveCount(0);
	expect(await account.localCounts()).toMatchObject({ entries: 1 });

	await account.leaveGuestButton.click();
	await account.confirmLeaveButton.click();
	await account.expectChoices();
	await page.reload();
	await account.expectChoices();
	expect(await account.localCounts()).toMatchObject({ entries: 0 });

	await account.continueAsGuest();
	await account.open("Tracker");
	await tracker.expectVisible();
	await tracker.expectNoEntry("arms");
	expect(api.requestedPaths("/api/sync")).toEqual([]);
});
