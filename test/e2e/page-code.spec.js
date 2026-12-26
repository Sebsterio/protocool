// Each page's code is a file of its own (ADR 0031), which a real browser can fail to load.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

test.use({
	// It would have the file from the start, and requests that go through it can't be blocked
	serviceWorkers: "block",
	allowConsole: [
		{
			pattern:
				/ERR_FAILED|Failed to fetch dynamically imported module|Service Worker registration blocked/,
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

test("ADR 0031, A-4, A-8: the target editor closes while its code loads, says so when that fails, and Try again opens it", async ({
	page,
}) => {
	const code = "**/assets/protocol-target-menu-*.js";
	const { promise: held, resolve: release } = Promise.withResolvers();
	await page.route(code, async (route) => {
		await held;
		await route.abort();
	});
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	const app = new App(page);
	await app.expectHeaderVisible();
	const editor = new ProtocolEditor(page);
	await editor.goto("standard");
	await editor.expectOpen();

	await editor.openLibrary();
	await editor.chooseCustomTarget();
	await expect(editor.targetDialog()).toBeVisible();
	await page.keyboard.press("Escape");
	await editor.expectLibraryClosed();
	await expect(editor.addTargetButton).toBeFocused();

	await editor.openLibrary();
	await editor.chooseCustomTarget();
	release();
	await expect(app.dialogFailed()).toBeVisible();
	await page.unroute(code);
	await app.tryAgain();
	await editor.expectCustomTargetOpen();
});

test("ADR 0031, A-4, A-8: the Entry modal closes while its code loads, says so when that fails, and Try again opens it", async ({
	page,
}) => {
	const code = "**/assets/entry-modal-*.js";
	const { promise: held, resolve: release } = Promise.withResolvers();
	await page.route(code, async (route) => {
		await held;
		await route.abort();
	});
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new TrackerPage(page).expectVisible();
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);

	await days.open("Shoulders", 0);
	// Its heading names it once the code is there
	await expect(modal.dialog).toHaveAccessibleName("Entry");
	await page.keyboard.press("Escape");
	await expect(modal.dialog).toHaveCount(0);
	await expect(days.cell("Shoulders", 0)).toBeFocused();

	await days.open("Shoulders", 0);
	release();
	const app = new App(page);
	await expect(app.dialogFailed()).toBeVisible();
	await page.unroute(code);
	await app.tryAgain();
	await modal.expectOpen("Add entry");
});
