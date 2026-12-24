// Each page's code is a file of its own (ADR 0031), which a real browser can fail to load.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";

test.use({
	allowConsole: [
		{
			pattern: /ERR_FAILED|Failed to fetch dynamically imported module/,
			issue: "https://github.com/Sebsterio/protocool/issues/30",
		},
	],
});

test("ADR 0031, A-4: a page whose code can't be loaded says so, and Try again opens it", async ({
	page,
}) => {
	const code = "**/assets/settings-*.js";
	await page.route(code, (route) => route.abort());
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	const app = new App(page);
	await app.goTo("Settings");
	await expect(app.pageFailed()).toBeVisible();
	await page.unroute(code);
	await app.tryAgain();
	await expect(app.heading("Settings")).toBeVisible();
});
