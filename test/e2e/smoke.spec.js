import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { TrackerPage } from "./pages/tracker.js";

// Harness check: the production build is served and a fresh browser lands on the Account page.
test("a fresh browser sees the Account page's three choices", async ({ page }) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.expectChoices();
});

test("#85: on a phone, a tap anywhere on a navigation link opens its own page", async ({
	page,
}) => {
	await page.setViewportSize({ width: 360, height: 740 });
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).expectLinksTakeTheirTaps();
});

test("ADR 0031: the start does nothing that the Content Security Policy blocks", async ({
	page,
}) => {
	// Not in the console: the browser reports it only as an event
	await page.addInitScript(() => {
		globalThis.blocked = [];
		globalThis.document.addEventListener("securitypolicyviolation", (e) =>
			globalThis.blocked.push(`${e.violatedDirective}: ${e.blockedURI} in ${e.sourceFile}`)
		);
	});
	const account = new AccountPage(page);
	await account.goto();
	await account.expectChoices();
	expect(await page.evaluate(() => globalThis.blocked)).toEqual([]);
});

test("#153: the header doesn't push the page down when the app starts with data on the device", async ({
	page,
}) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	const tracker = new TrackerPage(page);
	await tracker.expectVisible();
	await page.addInitScript(() => {
		globalThis.shifted = [];
		new globalThis.PerformanceObserver((list) => {
			for (const { sources } of list.getEntries())
				globalThis.shifted.push(...sources.map(({ node }) => node?.nodeName));
		}).observe({ type: "layout-shift", buffered: true });
	});
	// As on a phone. Otherwise the first paint can come after the header
	const devTools = await page.context().newCDPSession(page);
	await devTools.send("Emulation.setCPUThrottlingRate", { rate: 6 });
	await page.reload();
	await tracker.expectVisible();
	expect(await page.evaluate(() => globalThis.shifted)).not.toContain("MAIN");
});
