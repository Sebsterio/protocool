import { test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";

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
