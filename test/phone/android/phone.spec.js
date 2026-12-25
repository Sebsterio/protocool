// Chrome on an Android emulator: its on-screen keyboard, and a background tab that is suspended. Desktop browsers have
// neither.
import { _android as android, test as base, expect } from "@playwright/test";

import { AccountPage } from "../../e2e/pages/account.js";
import { TrackerDays } from "../../e2e/pages/tracker-days.js";
import { TrackerPage } from "../../e2e/pages/tracker.js";

import { ChromeTabs } from "./chrome-tabs.js";

const URL = "http://localhost:5055";

const test = base.extend({
	// eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures' names from this pattern
	device: async ({}, use, testInfo) => {
		const [device] = await android.devices();
		if (!device) throw new Error("No Android emulator is running");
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
	await device.shell("pm clear com.android.chrome");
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
	const report = async (what) => {
		await page.waitForTimeout(3000);
		const lines = async (command) =>
			String(await device.shell(command))
				.split("\n")
				.map((line) => line.trim().slice(0, 200));
		const input = (await lines("dumpsys input_method")).filter((line) =>
			/InputShown|ShowRequested|mCurMethodId|ImeWindowVis|mServedView|HardKeyboard/i.test(line)
		);
		const windows = (await lines("dumpsys window")).filter((line) =>
			/type=ime|mImeShowing/.test(line)
		);
		const inPage = await page.evaluate(() => [
			globalThis.document.activeElement.outerHTML.slice(0, 200),
			globalThis.innerHeight,
			globalThis.visualViewport.height,
			globalThis.devicePixelRatio,
		]);
		console.log("TRIAL", what, JSON.stringify({ input, windows, inPage }, null, 1));
		console.log(`SHOT ${what} ${(await device.screenshot()).toString("base64")}`);
	};
	await report("first");
	await reps.tap();
	await report("playwright");
	const box = await reps.boundingBox();
	const session = await context.newCDPSession(page);
	await session.send("Input.synthesizeTapGesture", {
		x: box.x + box.width / 2,
		y: box.y + box.height / 2,
	});
	await report("gesture");
	const xml = String(
		await device.shell("uiautomator dump /sdcard/ui.xml > /dev/null; cat /sdcard/ui.xml")
	);
	const nodes = xml.match(/<node[^>]*(EditText|reps)[^>]*>/g) ?? [];
	console.log("TRIAL nodes", nodes.join("\n"));
	const [, left, top, right, bottom] =
		nodes.join(" ").match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/) ?? [];
	await device.shell(`input tap ${(+left + +right) / 2} ${(+top + +bottom) / 2}`);
	await report("finger");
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
	const next = await tabs.open(`${URL}/robots.txt`);
	await expect.poll(() => old.run(() => globalThis.document.visibilityState)).toBe("hidden");
	await new Promise((resolve) => setTimeout(resolve, 5000)); // a phone doesn't suspend it at once
	await old.suspend();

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
	expect(upgrade).toBe("done");
});
