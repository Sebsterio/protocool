// Chrome on an Android emulator: its on-screen keyboard, and a background tab that is suspended. Desktop browsers have
// neither.
import { _android as android, test as base, expect } from "@playwright/test";

import { AccountPage } from "../../e2e/pages/account.js";
import { TrackerDays } from "../../e2e/pages/tracker-days.js";
import { TrackerPage } from "../../e2e/pages/tracker.js";

import { ChromeTabs } from "./chrome-tabs.js";

const URL = "http://localhost:5055";

/** Chrome as if just installed, without the question about notifications, whose dialog would keep the focus. */
const resetChrome = async (device) => {
	await device.shell("pm clear com.android.chrome");
	await device.shell("pm grant com.android.chrome android.permission.POST_NOTIFICATIONS");
};

const test = base.extend({
	// eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures' names from this pattern
	device: async ({}, use, testInfo) => {
		const [device] = await android.devices();
		if (!device) throw new Error("No Android emulator is running");
		await resetChrome(device);
		await use(device);
		await device.screenshot({ path: testInfo.outputPath("screen.png") });
		await device.close();
	},
});

test("M-31: the second tap on a number box opens the on-screen keyboard, and the first doesn't", async ({
	device,
}) => {
	const isKeyboardShown = async () =>
		String(await device.shell("dumpsys input_method")).includes("mInputShown=true");
	const context = await device.launchBrowser({ baseURL: URL, hasTouch: true });
	const page = await context.newPage();
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await new TrackerDays(page).cell("chest", 0).tap();
	await page.waitForTimeout(700); // the bar takes presses by then
	await tracker.quickButton("Log/Plan").tap();
	await page.waitForTimeout(700);

	const reps = tracker.quickInput("reps");
	await reps.tap();
	await expect(tracker.quickButton("+5 reps")).toBeVisible();
	await page.waitForTimeout(2000);
	expect(await isKeyboardShown()).toBe(false);
	await reps.tap();
	await expect.poll(isKeyboardShown).toBe(true);
});

test("#466: a suspended tab in the background lets a new version upgrade the database", async ({
	device,
}) => {
	const tabs = await ChromeTabs.start(device);
	const old = await tabs.open(`${URL}/`);
	const hasDatabase = () =>
		old.run(async () =>
			(await globalThis.indexedDB.databases()).some(({ name }) => name === "protocool")
		);
	await expect.poll(hasDatabase).toBe(true);
	await old.run(() =>
		globalThis.document.addEventListener("freeze", () =>
			globalThis.localStorage.setItem("frozen", "yes")
		)
	);
	const next = await tabs.open(`${URL}/api/health`); // not the app, which the service worker gives for other addresses
	await expect.poll(() => old.run(() => globalThis.document.visibilityState)).toBe("hidden");
	await new Promise((resolve) => setTimeout(resolve, 5000)); // a phone doesn't suspend it at once
	await old.suspend();
	await expect.poll(() => next.run(() => globalThis.localStorage.getItem("frozen"))).toBe("yes");

	// What a new version of the app does at its start
	const upgrade = await next.run(async () => {
		const all = await globalThis.indexedDB.databases();
		const { version } = all.find(({ name }) => name === "protocool");
		return new Promise((resolve) => {
			const request = globalThis.indexedDB.open("protocool", version + 10);
			request.onsuccess = () => resolve("done");
			request.onerror = () => resolve(String(request.error));
			setTimeout(() => resolve("blocked"), 10_000);
		});
	});
	old.close();
	next.close();
	expect(upgrade).toBe("done");
});
