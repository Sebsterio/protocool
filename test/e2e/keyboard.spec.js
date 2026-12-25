import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

test("T-12: Tab goes to the corner, the row headers, today and the sync status, without moving the days", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();

	await tracker.tabTo(tracker.showNames);
	const before = await tracker.scrollPosition();
	const stops = [tracker.target("cardio"), tracker.todayCell("cardio"), tracker.syncStatus];
	for (const stop of stops) {
		await page.keyboard.press("Tab");
		await expect(stop).toBeFocused();
	}
	for (const stop of [stops[1], stops[0], tracker.showNames]) {
		await page.keyboard.press("Shift+Tab");
		await expect(stop).toBeFocused();
	}
	expect(await tracker.scrollPosition()).toBe(before);
});

for (const viewport of [
	{ width: 1280, height: 800 },
	{ width: 375, height: 667 },
]) {
	test(`T-12, T-3: arrow keys move between cells and scroll each into view (${viewport.width} px)`, async ({
		page,
	}) => {
		const account = new AccountPage(page);
		const tracker = new TrackerPage(page);
		await page.setViewportSize(viewport);
		await account.goto();
		await account.continueAsGuest();
		await tracker.expectVisible();
		await tracker.showNames.click();
		await expect(tracker.hideNames).toBeVisible();
		await tracker.tabTo(tracker.todayCell("cardio"));

		for (let day = 1; day <= 20; day++) {
			await page.keyboard.press("ArrowRight");
			await expect.poll(() => tracker.focusedCell()).toEqual({ target: "cardio", day, hidden: 0 });
		}
		for (let day = 19; day >= -20; day--) {
			await page.keyboard.press("ArrowLeft");
			await expect.poll(() => tracker.focusedCell()).toEqual({ target: "cardio", day, hidden: 0 });
		}

		// A held key: one step per frame, which is faster than keyboards repeat
		for (let i = 0; i < 60; i++) {
			await page.keyboard.down("ArrowRight");
			await tracker.nextFrame();
		}
		await page.keyboard.up("ArrowRight");
		await expect
			.poll(() => tracker.focusedCell())
			.toEqual({ target: "cardio", day: 40, hidden: 0 });

		// Down to the last row, where the focus stays, and up again
		for (const key of ["ArrowDown", "ArrowUp"]) {
			for (let i = 0; i < 12; i++) {
				await page.keyboard.press(key);
				await expect.poll(async () => (await tracker.focusedCell()).hidden).toBe(0);
			}
		}
		expect(await tracker.focusedCell()).toEqual({ target: "cardio", day: 40, hidden: 0 });
	});
}

test("T-15, T-16: the arrow keys move the selection, also to days that aren't drawn yet, and show it in full", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await page.setViewportSize({ width: 375, height: 667 });
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.keyToToday("chest");
	await page.keyboard.press("Enter");
	await tracker.expectSelected("chest");
	// Far enough that the table draws more days, both ways
	for (const [key, step, times] of [
		["ArrowRight", 1, 22],
		["ArrowLeft", -1, 44],
	]) {
		const start = (await tracker.focusedCell()).day;
		for (let i = 1; i <= times; i++) {
			await page.keyboard.press(key);
			await expect.poll(async () => (await tracker.focusedCell()).day).toBe(start + step * i);
			await expect(tracker.selectedPill).toBeFocused();
			if (i > times - 3) await tracker.expectSelectedInView();
		}
	}
	for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowDown");
	await expect(tracker.selectedPill).toBeFocused();
	await tracker.expectSelectedInView();
	await expect(tracker.quickBar).toHaveCount(1);
});

test("T-12: Tab returns to the last cell, also after the arrow keys scrolled the days", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.tabTo(tracker.todayCell("cardio"));

	let day = 0;
	for (const [key, step, times] of [
		["ArrowRight", 1, 9],
		["ArrowLeft", -1, 20],
	]) {
		for (let i = 0; i < times; i++) {
			await page.keyboard.press(key);
			await tracker.nextFrame();
		}
		day += step * times;
		await expect.poll(() => tracker.focusedCell()).toEqual({ target: "cardio", day, hidden: 0 });
		await page.keyboard.press("Tab");
		await expect(tracker.syncStatus).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		expect(await tracker.focusedCell()).toEqual({ target: "cardio", day, hidden: 0 });
	}
});

test("T-2, T-14: the first click after midnight selects the cell that was clicked, and Edit opens it", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const modal = new EntryModal(page);
	await page.clock.setFixedTime(new Date("2026-12-08T23:50:00Z"));
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await page.clock.setFixedTime(new Date("2026-12-09T07:00:00Z"));
	await new TrackerDays(page).open("cardio", 0);
	await modal.expectOpen("Add entry");
	await expect(modal.dialog).toContainText("Tue Dec 08 2026");
});

test("T-12: after scrolling the focused cell away, an arrow key goes to a cell in view", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.tabTo(tracker.todayCell("cardio"));

	expect(await tracker.scrollToGaps(20, 200)).toEqual([]);
	await expect(tracker.table).toBeFocused();
	const before = await tracker.scrollPosition();
	await page.keyboard.press("ArrowRight");
	expect((await tracker.focusedCell()).hidden).toBe(0);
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
	const activate = async (control, key = "Enter") => {
		await tracker.tabTo(control);
		await press(key);
	};

	await tracker.keyToToday("arms");
	await tracker.keyToEdit("Enter");
	await modal.expectOpen("Add entry");
	await activate(modal.level("Medium"), "Space");
	await expect(today).toBeFocused();
	await days.expectLevel("arms", 0, "done");

	await tracker.keyToEdit("Enter");
	await modal.expectOpen("Edit entry");
	await tracker.tabTo(modal.notes);
	await page.keyboard.type("First session");
	await activate(modal.doneButton);
	await expect(today).toBeFocused();

	const startPick = async () => {
		await tracker.keyToEdit("Space");
		await modal.expectOpen("Edit entry");
		await expect(modal.notes).toHaveValue("First session");
		await activate(modal.duplicateButton);
		await modal.expectPicking(true);
		await expect(today).toBeFocused();
	};

	await startPick();
	await press("ArrowLeft");
	await expect(yesterday).toBeFocused();
	await press("Enter");
	await modal.expectPicking(false);
	await expect(yesterday).toBeFocused();
	await days.expectLevel("arms", -1, "done");

	await press("ArrowRight");
	await expect(today).toBeFocused();
	await startPick();
	await press("ArrowLeft");
	await expect(yesterday).toBeFocused();
	await press("Space");
	await expect(modal.confirmCancelButton).toBeFocused();
	await press("Enter");
	await modal.expectPicking(true);
	await expect(yesterday).toBeFocused();
	await press("Enter");
	await expect(modal.confirmCancelButton).toBeFocused();
	await activate(modal.replaceButton);
	await modal.expectPicking(false);
	await expect(yesterday).toBeFocused();
	await tracker.keyToEdit("Enter");
	await modal.expectOpen("Edit entry");
	await expect(modal.notes).toHaveValue("First session");
	await press("Escape");
	await expect(yesterday).toBeFocused();

	await press("ArrowRight");
	await expect(today).toBeFocused();
	await startPick();
	await press("ArrowLeft");
	await expect(yesterday).toBeFocused();
	await press("Escape");
	await modal.expectOpen("Edit entry");
	await activate(modal.doneButton);
	await expect(today).toBeFocused();
});

test("#153: a page opened by keyboard has the focus once it has loaded", async ({ page }) => {
	const account = new AccountPage(page);
	const app = new App(page);
	const protocols = new ProtocolsPage(page);
	await account.goto();
	await account.continueAsGuest();
	await app.goTo("Protocols");
	await protocols.duplicate("Standard protocol");
	await protocols.editByKeyboard("Standard protocol (copy)");
	await new ProtocolEditor(page).expectOpen();
	await app.expectPageFocused();
});
