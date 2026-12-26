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
	await tracker.expectNoEntry("Shoulders");

	await tracker.addEntry({ target: "Shoulders", level: "Medium" });
	await tracker.expectEntry("Shoulders");
	await expect(tracker.activityCount()).toHaveCount(1);

	await page.reload();
	await tracker.expectVisible();
	await tracker.expectEntry("Shoulders");

	// Only the session lookup goes to the server; nothing is synced
	expect(api.requestedPaths("/api/sync")).toEqual([]);
	expect(api.requestedPaths("/api/").filter((p) => p !== "GET /api/auth/get-session")).toEqual([]);
	// The entry lives in IndexedDB, not in localStorage
	expect(await account.localCounts()).toMatchObject({ entries: 1 });
	expect(await account.storage()).toEqual({ local: {}, session: {} });
});

test("A-9, A-18: leaving guest mode deletes the data, after a confirmation", async ({ page }) => {
	const api = new ApiLog(page);
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.addEntry({ target: "Shoulders", level: "Medium" });
	await tracker.expectEntry("Shoulders");

	await account.open("Account");
	await expect(account.guestNotice()).toBeVisible();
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
	await tracker.expectVisible(); // A-30
	await tracker.expectNoEntry("Shoulders");
	expect(api.requestedPaths("/api/sync")).toEqual([]);
});
