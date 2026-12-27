// The service worker (ADR 0026): the app without a network (A-16), and new versions (A-17).
import { DeployedApp } from "./deployed-app.js";
import { test as base, expect, watchConsole } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { SettingsPage } from "./pages/settings.js";
import { TrackerPage } from "./pages/tracker.js";

const ISSUE = "https://github.com/Sebsterio/protocool/issues/30";

const test = base.extend({
	deployed: async ({ browserName: _ }, use) => {
		const deployed = await DeployedApp.start();
		await use(deployed);
		await deployed.stop();
	},
	baseURL: async ({ deployed }, use) => use(deployed.url),
});

const openAsGuest = async (page) => {
	await page.goto("/");
	await new AccountPage(page).continueAsGuest();
	const app = new App(page);
	await app.expectHeaderVisible(); // the choice is saved
	await app.expectWorksOffline();
};

test.describe("without a network", () => {
	// The session lookup and the look for a new version fail
	test.use({ allowConsole: [{ pattern: /ERR_CONNECTION_REFUSED/, issue: ISSUE }] });

	test("A-16: after the first visit every page opens, with the data on the device", async ({
		page,
		deployed,
	}) => {
		await openAsGuest(page);
		await deployed.goOffline();

		const app = new App(page);
		for (const [path, heading] of [
			["/settings", "Settings"],
			["/statistics", "Statistics"],
			["/no-such-page", "Page not found"],
			["/protocols/standard/edit", "Edit protocol"],
			["/protocols/public", "Protocols"],
			["/protocols/private", "Protocols"],
		]) {
			await page.goto(path);
			await expect(app.heading(heading)).toBeVisible();
		}
		await page.goto("/account");
		await expect(new AccountPage(page).leaveGuestButton).toBeVisible();

		await app.goTo("Protocols");
		await expect(new ProtocolsPage(page).row("Standard protocol")).toBeVisible();
		await app.goTo("Tracker");
		const tracker = new TrackerPage(page);
		await tracker.expectVisible();
		await tracker.expectIconsLoaded();

		// Both Silhouette sets must have the complete picker.
		const male = await tracker.iconUrl("Shoulders");
		expect(male).toMatch(/^data:image\/svg/);
		await tracker.expectWholeIconSet("Silhouette", "male");
		const settings = new SettingsPage(page);
		await settings.open();
		await settings.radio("Female").check();
		await app.goTo("Tracker");
		await tracker.expectIconsLoaded();
		const female = await tracker.iconUrl("Shoulders");
		expect(female).toMatch(/^data:image\/svg/);
		expect(female).not.toBe(male);
		await tracker.expectWholeIconSet("Silhouette", "female");
	});

	for (const style of ["Anatomic", "Contour"])
		test(`A-32, A-16: both ${style} sets load for the first time offline and survive a reload`, async ({
			page,
			deployed,
		}) => {
			await openAsGuest(page);
			const tracker = new TrackerPage(page);
			await tracker.expectIconsLoaded();
			const original = await tracker.iconUrl("Shoulders");
			await deployed.goOffline();

			const settings = new SettingsPage(page);
			await settings.open();
			await settings.radio(style).check();
			await tracker.goto();
			await tracker.expectIconsLoaded();
			const male = await tracker.iconUrl("Shoulders");
			expect(male).toMatch(/^data:image\/svg/);
			await tracker.expectWholeIconSet(style, "male");
			expect(male).not.toBe(original);

			await settings.open();
			await settings.radio("Female").check();
			await tracker.goto();
			await tracker.expectIconsLoaded();
			const female = await tracker.iconUrl("Shoulders");
			expect(female).toMatch(/^data:image\/svg/);
			expect(female).not.toBe(male);
			await tracker.expectWholeIconSet(style, "female");
			await page.reload();
			await tracker.expectIconsLoaded();
			expect(await tracker.iconUrl("Shoulders")).toBe(female);
			await tracker.expectWholeIconSet(style, "female");
			await settings.open();
			await expect(settings.radio(style)).toBeChecked();
			await expect(settings.radio("Female")).toBeChecked();
		});
});

test("ADR 0026: an API address goes to the server, also when the service worker answers for the pages", async ({
	page,
}) => {
	await openAsGuest(page);
	const answer = await page.goto("/api/auth/get-session");
	expect(await answer.json()).toBeNull();
});

test("A-17: a new version is offered in every tab, and opens only in the one where the user accepts", async ({
	page,
	context,
	deployed,
}) => {
	await openAsGuest(page);
	const app = new App(page);
	const otherPage = await context.newPage();
	const expectCleanConsole = watchConsole(otherPage);
	await otherPage.goto("/");
	const other = new App(otherPage);
	await expect(other.navLink("Tracker")).toBeVisible();
	await expect(app.updateOffer()).toHaveCount(0);

	await deployed.deploy("v2");
	await other.returnToTab();
	await expect(app.updateOffer()).toBeVisible();
	await expect(other.updateOffer()).toBeVisible();
	expect([await app.version(), await other.version()]).toEqual([null, null]);

	await app.reloadToUpdate();
	await expect.poll(() => app.version()).toBe("v2");
	await expect(app.navLink("Tracker")).toBeVisible();
	await expect(app.updateOffer()).toHaveCount(0);

	// The other tab goes on with the old version, also on a page whose old file is gone
	await other.goTo("Settings");
	await expect(other.heading("Settings")).toBeVisible();
	expect(await other.version()).toBeNull();

	await other.reloadToUpdate();
	await expect.poll(() => other.version()).toBe("v2");
	await other.goTo("Statistics");
	await expect(other.heading("Statistics")).toBeVisible();
	expectCleanConsole();
});

test("A-17: Later hides the offer until the next load, which still opens the old version", async ({
	page,
	deployed,
}) => {
	await openAsGuest(page);
	const app = new App(page);
	await deployed.deploy("v2");
	await app.returnToTab();
	await app.updateLater();
	await app.expectPageFocused();
	await expect(app.updateOffer()).toHaveCount(0);

	await page.reload();
	await expect(app.updateOffer()).toBeVisible();
	expect(await app.version()).toBeNull();
});
