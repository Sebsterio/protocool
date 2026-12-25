// Chrome on an Android emulator: its on-screen keyboard, and a background tab that is suspended. Desktop browsers have
// neither.
import { _android as android, test as base, expect } from "@playwright/test";

import { AccountPage } from "../../e2e/pages/account.js";
import { TrackerDays } from "../../e2e/pages/tracker-days.js";
import { TrackerPage } from "../../e2e/pages/tracker.js";

const URL = "http://localhost:5055";

const test = base.extend({
	// eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures' names from this pattern
	phone: async ({}, use, testInfo) => {
		const [device] = await android.devices();
		if (!device) throw new Error("No Android emulator is running");
		await device.shell("pm clear com.android.chrome");
		const context = await device.launchBrowser({ baseURL: URL });
		await use({
			context,
			isKeyboardShown: async () =>
				/mInputShown=true/.test(String(await device.shell("dumpsys input_method"))),
		});
		await device.screenshot({ path: testInfo.outputPath("screen.png") });
		await context.close();
		await device.close();
	},
});

const openAsGuest = async (page) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new TrackerPage(page).expectVisible();
};

test("M-31: the second tap on a number box opens the on-screen keyboard, and the first doesn't", async ({
	phone,
}) => {
	const page = await phone.context.newPage();
	const tracker = new TrackerPage(page);
	await openAsGuest(page);
	await new TrackerDays(page).cell("chest", 0).tap();
	await page.waitForTimeout(700); // the bar takes presses by then
	await tracker.quickButton("Log/Plan").tap();
	await page.waitForTimeout(700);

	const reps = tracker.quickInput("reps");
	await reps.tap();
	await expect(tracker.quickButton("+5 reps")).toBeVisible();
	await page.waitForTimeout(2000);
	expect(await phone.isKeyboardShown()).toBe(false);
	await reps.tap();
	await expect.poll(phone.isKeyboardShown).toBe(true);
});

test("#466: a suspended tab in the background lets a new version upgrade the database", async ({
	phone,
}) => {
	const old = await phone.context.newPage();
	await openAsGuest(old);
	const next = await phone.context.newPage();
	await next.goto("/robots.txt");
	await expect.poll(() => old.evaluate(() => globalThis.document.visibilityState)).toBe("hidden");
	await old.waitForTimeout(5000);
	const session = await phone.context.newCDPSession(old);
	await session.send("Page.setWebLifecycleState", { state: "frozen" });

	// What a new version of the app does at its start
	const upgrade = await next.evaluate(async () => {
		const { version } = (await globalThis.indexedDB.databases()).find(
			({ name }) => name === "protocool"
		);
		return new Promise((resolve) => {
			const request = globalThis.indexedDB.open("protocool", version + 10);
			request.onsuccess = () => resolve("done");
			request.onerror = () => resolve(String(request.error));
			setTimeout(() => resolve("blocked"), 10_000);
		});
	});
	expect(upgrade).toBe("done");
});
