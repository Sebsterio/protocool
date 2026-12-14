import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { EntryModal } from "./pages/entry-modal.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

test("T-10: Tab reaches today without moving the days, then leaves the table", async ({ page }) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();

	await tracker.tabTo(tracker.table);
	const before = await tracker.scrollPosition();
	let reachedToday = false;
	for (let i = 0; i < 200 && (await tracker.hasFocus()); i++) {
		await page.keyboard.press("Tab");
		reachedToday ||= await tracker.isFocused(tracker.todayCell("arms"));
	}
	expect(reachedToday).toBe(true);
	expect(await tracker.hasFocus()).toBe(false);
	expect(await tracker.scrollPosition()).toBe(before);
});

test("T-10, D-1, D-3: log, edit and duplicate by keyboard, returning to the right cell", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();

	const today = days.cell("arms", 0);
	const yesterday = days.cell("arms", -1);
	const press = (key) => page.keyboard.press(key);
	const activate = async (control, key = "Enter", direction = "Tab") => {
		await tracker.tabTo(control, direction);
		await press(key);
	};

	await activate(today);
	await modal.expectOpen("Add entry");
	await activate(modal.level("Medium"), "Space");
	await expect(today).toBeFocused();
	await days.expectLevel("arms", 0, "done");

	await press("Enter");
	await modal.expectOpen("Edit entry");
	await tracker.tabTo(modal.notes);
	await page.keyboard.type("First session");
	await activate(modal.saveButton);
	await expect(today).toBeFocused();

	const startPick = async () => {
		await press("Space");
		await modal.expectOpen("Edit entry");
		await expect(modal.notes).toHaveValue("First session");
		await activate(modal.duplicateButton);
		await modal.expectPicking(true);
		await expect(today).toBeFocused();
	};

	await startPick();
	await activate(yesterday, "Enter", "Shift+Tab");
	await modal.expectOpen("Add entry");
	await expect(modal.notes).toHaveValue("First session");
	await tracker.tabTo(modal.notes);
	await press("End");
	await page.keyboard.type(" copy");
	await expect(modal.notes).toHaveValue("First session copy");
	await activate(modal.saveButton);
	await expect(yesterday).toBeFocused();
	await days.expectLevel("arms", -1, "done");

	await tracker.tabTo(today);
	await startPick();
	await activate(yesterday, "Space", "Shift+Tab");
	await expect(modal.confirmCancelButton).toBeFocused();
	await press("Enter");
	await modal.expectPicking(true);
	await expect(yesterday).toBeFocused();
	await press("Enter");
	await expect(modal.confirmCancelButton).toBeFocused();
	await activate(modal.continueButton);
	await modal.expectOpen("Edit entry");
	await expect(modal.dialog).toBeFocused();
	await activate(modal.saveButton, "Space");
	await expect(yesterday).toBeFocused();
	await press("Enter");
	await modal.expectOpen("Edit entry");
	await expect(modal.notes).toHaveValue("First session");
	await press("Escape");
	await expect(yesterday).toBeFocused();

	await tracker.tabTo(today);
	await startPick();
	await tracker.tabTo(yesterday, "Shift+Tab");
	await press("Escape");
	await modal.expectOpen("Edit entry");
	await activate(modal.cancelButton);
	await expect(today).toBeFocused();
});
