// Selecting a cell of the tracker: what needs a real layout (T-14 to T-17). The rest is in
// client/test/component/tracker-selection.test.jsx.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { Appearance } from "./pages/appearance.js";
import { EntryModal } from "./pages/entry-modal.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

const openAsGuest = async (page) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new TrackerPage(page).expectVisible();
};

for (const cellHeight of [1, 3]) {
	test(`T-16, T-17: the selected pill, its row's header and its date grow, at cell height ${cellHeight}`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		await page.setViewportSize({ width: 690, height: 800 });
		await new Appearance(page).saveBeforeLoad({
			cellHeight,
			trackerScale: 150,
			targetsExpanded: false,
		});
		await openAsGuest(page);
		const height = (cellHeight * 18 + 36) * 1.5;
		const width = 153;
		for (const target of ["Cardio", "Chest", "Calves"]) {
			await tracker.selectToday(target);
			const { pill, header, date, icon } = await tracker.selectedSizes();
			expect(pill.width).toBeCloseTo(width * 1.12, 0);
			expect(Math.abs(pill.height - height * 1.15)).toBeLessThan(1);
			// The rows have a line under them
			expect(Math.abs(header.height - height * (cellHeight === 1 ? 4 / 3 : 1.15))).toBeLessThan(2);
			expect(date.width).toBeCloseTo(width * 1.12, 0);
			expect(icon.width).toBeGreaterThan(await tracker.iconWidth("Back"));
			await tracker.expectHeaderFits();
			await tracker.expectSelectedInView();
		}
		// The days haven't moved, nor the columns' widths
		await tracker.expectCenteredToday(width);
	});
}

test("T-16: in Vivid at cell height 1, the selected pill grows as far as three lines need", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await new Appearance(page).saveBeforeLoad({ trackerSkin: "vivid", cellHeight: 1 });
	await page.setViewportSize({ width: 390, height: 760 });
	await openAsGuest(page);
	await days.open("Chest", 0);
	for (let i = 0; i < 3; i++) await modal.addPlan();
	await modal.close();
	await modal.expectClosed();
	await tracker.selectToday("Chest");
	await expect.poll(() => days.lineTexts("Chest", 0)).toHaveLength(3);
	expect((await tracker.selectedSizes()).pill.height).toBeCloseTo(3 * 22 + 18, 0);
	await days.expectTextFits("Chest", 0);
});

test("T-16: on a phone the pill grows for its lines and scrolls into view, clear of the sidebar", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await page.setViewportSize({ width: 360, height: 640 });
	await openAsGuest(page);
	await days.open("Calves", 1);
	for (let i = 0; i < 9; i++) await modal.addPlan();
	await modal.close();
	await modal.expectClosed();
	await modal.dismiss(); // the Saved toast is over this row on a phone (M-28)

	await days.press("Calves", 1);
	// (25% of 640 px - 18 px of padding) / 22 px a line
	await expect.poll(() => days.lineTexts("Calves", 1)).toHaveLength(6);
	await days.expectHidden("Calves", 1, 3);
	await days.expectTextFits("Calves", 1);
	await tracker.expectSelectedInView();
	expect((await tracker.selectedSizes()).pill.height).toBeCloseTo(6 * 22 + 18, 0);

	await days.press("Calves", -1);
	await tracker.expectSelectedInView();
});

for (const direction of ["future", "past"]) {
	test(`T-16: scrolling back from the ${direction} to the selected cell doesn't move the grid`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		const days = new TrackerDays(page);
		const modal = new EntryModal(page);
		await page.setViewportSize({ width: 390, height: 760 });
		await openAsGuest(page);
		await days.open("Chest", 0);
		for (let i = 0; i < 4; i++) await modal.addLog();
		await modal.close();
		await modal.expectClosed();
		await tracker.selectToday("Chest");
		await tracker.expectSelectedInView();
		await page.waitForTimeout(500); // past the scroll into view

		// So far that the cell isn't drawn any more. Then back in large steps, until it is partly in view
		const step = direction === "future" ? 200 : -200;
		await tracker.scrollToGaps(6, step);
		await tracker.expectNoneSelected();
		await tracker.scrollToGaps(5, -step);
		await tracker.expectSelected("Chest");
		await expect.poll(() => days.lineTexts("Chest", 0)).toHaveLength(4);
		await page.waitForTimeout(500);
		expect(await tracker.todayOffset()).toBeCloseTo(200, -1);
	});
}

for (const [delay, hold] of [
	[60, 30],
	[330, 150],
]) {
	test(`T-14: a double press selects and deselects a cell that is partly out of view, ${delay} ms apart and held for ${hold} ms`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		await page.setViewportSize({ width: 390, height: 300 });
		await openAsGuest(page);
		await tracker.doublePressAtBottom(delay, hold);
		await tracker.expectNoneSelected();
		await expect(tracker.quickBar).toHaveCount(0);
	});
}

test("T-14: lifting the finger after a long touch presses nothing in the modal under it", async ({
	browser,
	baseURL,
	watch,
}) => {
	const context = await browser.newContext({
		baseURL,
		hasTouch: true,
		isMobile: true,
		viewport: { width: 390, height: 667 },
	});
	const page = await context.newPage();
	watch(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	// The backdrop is under the first, and Add log or Add plan under some of the others
	for (const target of ["Cardio", "Glutes", "Quads", "Calves"]) {
		await tracker.longTouch(days.cell(target, 0));
		await page.waitForTimeout(400); // for the click that must not come
		await modal.expectOpen("Add entry");
		await expect(modal.lines()).toHaveCount(0);
		await modal.doneButton.tap();
		await modal.expectClosed();
	}
	await context.close();
});

test("T-10, M-12, Q-8: lifting the finger after a long touch on a level moves the focus to no other cell or button", async ({
	browser,
	baseURL,
	watch,
}) => {
	const context = await browser.newContext({
		baseURL,
		hasTouch: true,
		isMobile: true,
		viewport: { width: 390, height: 667 },
	});
	const page = await context.newPage();
	watch(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	for (const target of ["Cardio", "Quads"]) {
		await tracker.longTouch(days.cell(target, 0));
		await modal.expectOpen("Add entry");
		await page.waitForTimeout(400); // until a touch counts again
		await tracker.longTouch(modal.level("Medium"));
		await modal.expectClosed();
		await page.waitForTimeout(400); // for the mouse events that must not come
		await days.expectLevel(target, 0, "planned");
		await expect(days.cell(target, 0)).toBeFocused();
	}

	// The same for the tick in the quick bar, whose place another action takes
	await days.cell("Chest", 0).tap();
	await tracker.quickButton("Level").tap();
	await page.waitForTimeout(400); // the second tap of a double tap does nothing
	await tracker.quickButton("Custom").tap();
	await page.waitForTimeout(400);
	await tracker.quickIntensity.fill("4");
	await tracker.longTouch(tracker.quickButton("Save level"));
	await page.waitForTimeout(400);
	await days.expectLevel("Chest", 0, "planned");
	await expect(tracker.quickButton("Level")).toBeFocused();
	await context.close();
});

test("T-14, T-15: a touch selects, a second deselects, and a long touch opens the cell", async ({
	browser,
	baseURL,
	watch,
}) => {
	const context = await browser.newContext({
		baseURL,
		hasTouch: true,
		isMobile: true,
		viewport: { width: 390, height: 760 },
	});
	const page = await context.newPage();
	watch(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await days.cell("Chest", 0).tap();
	await tracker.expectSelected("Chest");
	await tracker.longTouch(days.cell("Back", 0));
	await modal.expectOpen("Add entry");
	await expect(modal.dialog).toContainText("Back");
	await modal.doneButton.tap();
	await tracker.expectNoneSelected();
	await days.cell("Chest", 0).tap();
	await tracker.expectSelected("Chest");
	await days.cell("Chest", 0).tap();
	await tracker.expectNoneSelected();
	await context.close();
});

test("T-14: a cell deselected by touch looks like any other again", async ({
	browser,
	baseURL,
	watch,
}) => {
	const context = await browser.newContext({
		baseURL,
		hasTouch: true,
		isMobile: true,
		viewport: { width: 390, height: 760 },
	});
	const page = await context.newPage();
	watch(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	await openAsGuest(page);
	await days.cell("Chest", 0).tap();
	await tracker.expectSelected("Chest");
	await days.cell("Chest", 0).tap();
	await tracker.expectNoneSelected();
	expect(await days.look("Chest", 0)).toEqual(await days.look("Back", 0));
	await context.close();
});

test("T-23, D-1, D-8: in Vivid every empty cell that can be picked shows a tile, with its tail on it", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	await new Appearance(page).saveBeforeLoad({ trackerSkin: "vivid" });
	await openAsGuest(page);
	await tracker.addEntry({ target: "Chest", level: "Hard" });
	const background = async (target, offset) => (await days.look(target, offset)).background;
	const none = await background("Back", -1);
	expect(await background("Chest", -1)).toBe(none);

	await tracker.selectToday("Chest");
	await tracker.pressQuick(tracker.quickButton("Duplicate"));
	await page.mouse.move(0, 0);
	const tile = await background("Back", -1);
	expect(tile).not.toBe(none);
	expect(await background("Chest", -1)).toBe(tile);
	// The tail's two days
	await days.expectTail("Chest", 1, "done");
	expect(await background("Chest", 1)).toContain("gradient");
	await page.keyboard.press("Escape");

	await tracker.pressQuick(tracker.quickButton("Move"));
	await page.mouse.move(0, 0);
	expect(await background("Chest", -1)).toBe(tile);
	expect(await background("Back", -1)).toBe(none);
});
