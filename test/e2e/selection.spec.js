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

for (const [trackerSkin, cellHeight] of [
	["classic", 1],
	["classic", 3],
	["vivid", 1],
	["vivid", 3],
]) {
	test(`T-16, T-17: the selected pill, its row's header and its date grow, in ${trackerSkin} at cell height ${cellHeight}`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		await page.setViewportSize({ width: 690, height: 800 });
		await new Appearance(page).saveBeforeLoad({ trackerSkin, cellHeight, trackerScale: 150 });
		await openAsGuest(page);
		const isVivid = trackerSkin === "vivid";
		const height = (cellHeight * 18 + (isVivid ? 36 : 18)) * 1.5;
		const width = isVivid ? 153 : 135;
		for (const target of ["cardio", "chest", "calves"]) {
			await tracker.selectToday(target);
			const { pill, header, date, icon } = await tracker.selectedSizes();
			expect(pill.width).toBeCloseTo(width * 1.25, 0);
			expect(Math.abs(pill.height - (height * 4) / 3)).toBeLessThan(1);
			// Vivid's rows have a line under them
			expect(Math.abs(header.height - (height * 4) / 3)).toBeLessThan(2);
			expect(date.width).toBeCloseTo(width * 1.25, 0);
			expect(icon.width).toBeGreaterThan(await tracker.iconWidth("back"));
			await tracker.expectHeaderFits();
			await tracker.expectSelectedInView();
		}
		// The days haven't moved, nor the columns' widths
		await tracker.expectCenteredToday(width);
	});
}

test("T-16: in Vivid at cell height 1, three lines fit in the selected pill without it growing", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await new Appearance(page).saveBeforeLoad({ trackerSkin: "vivid", cellHeight: 1 });
	await page.setViewportSize({ width: 390, height: 760 });
	await openAsGuest(page);
	await days.open("chest", 0);
	for (let i = 0; i < 3; i++) await modal.addPlan();
	await modal.close();
	await modal.expectClosed();
	await tracker.selectToday("chest");
	await expect.poll(() => days.lineTexts("chest", 0)).toHaveLength(3);
	expect((await tracker.selectedSizes()).pill.height).toBeCloseTo(72, 0);
	await days.expectTextFits("chest", 0);
});

test("T-16: on a phone the pill grows for its lines and scrolls into view, clear of the sidebar", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await page.setViewportSize({ width: 360, height: 640 });
	await openAsGuest(page);
	await days.open("calves", 1);
	for (let i = 0; i < 9; i++) await modal.addPlan();
	await modal.close();
	await modal.expectClosed();

	await days.press("calves", 1);
	// (25% of 640 px - 18 px of padding) / 18 px a line
	await expect.poll(() => days.lineTexts("calves", 1)).toHaveLength(7);
	await days.expectHidden("calves", 1, 2);
	await days.expectTextFits("calves", 1);
	await tracker.expectSelectedInView();
	expect((await tracker.selectedSizes()).pill.height).toBeCloseTo(7 * 18 + 18, 0);

	await days.press("calves", -1);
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
		await days.open("chest", 0);
		for (let i = 0; i < 4; i++) await modal.addLog();
		await modal.close();
		await modal.expectClosed();
		await tracker.selectToday("chest");
		await tracker.expectSelectedInView();
		await page.waitForTimeout(500); // past the scroll into view

		// So far that the cell isn't drawn any more. Then back in large steps, until it is partly in view
		const step = direction === "future" ? 200 : -200;
		await tracker.scrollToGaps(6, step);
		await tracker.expectNoneSelected();
		await tracker.scrollToGaps(5, -step);
		await tracker.expectSelected("chest");
		await expect.poll(() => days.lineTexts("chest", 0)).toHaveLength(4);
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
	for (const target of ["cardio", "glutes", "quads", "calves"]) {
		await tracker.longTouch(days.cell(target, 0));
		await page.waitForTimeout(400); // for the click that must not come
		await modal.expectOpen("Add entry");
		await expect(modal.lines()).toHaveCount(0);
		await modal.doneButton.tap();
		await modal.expectClosed();
	}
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
	await days.cell("chest", 0).tap();
	await tracker.expectSelected("chest");
	await tracker.longTouch(days.cell("back", 0));
	await modal.expectOpen("Add entry");
	await expect(modal.dialog).toContainText("back");
	await modal.doneButton.tap();
	await tracker.expectNoneSelected();
	await days.cell("chest", 0).tap();
	await tracker.expectSelected("chest");
	await days.cell("chest", 0).tap();
	await tracker.expectNoneSelected();
	await context.close();
});

for (const trackerSkin of ["classic", "vivid"]) {
	test(`T-14: a cell deselected by touch looks like any other again, in ${trackerSkin}`, async ({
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
		await new Appearance(page).saveBeforeLoad({ trackerSkin });
		await openAsGuest(page);
		await days.cell("chest", 0).tap();
		await tracker.expectSelected("chest");
		await days.cell("chest", 0).tap();
		await tracker.expectNoneSelected();
		expect(await days.look("chest", 0)).toEqual(await days.look("back", 0));
		await context.close();
	});
}

test("T-23, D-1, D-8: in Vivid every empty cell that can be picked shows a tile, with its tail on it", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	await new Appearance(page).saveBeforeLoad({ trackerSkin: "vivid" });
	await openAsGuest(page);
	await tracker.addEntry({ target: "chest", level: "Hard" });
	const background = async (target, offset) => (await days.look(target, offset)).background;
	const none = await background("back", -1);
	expect(await background("chest", -1)).toBe(none);

	await tracker.selectToday("chest");
	await tracker.pressQuick(tracker.quickButton("Duplicate"));
	await page.mouse.move(0, 0);
	const tile = await background("back", -1);
	expect(tile).not.toBe(none);
	expect(await background("chest", -1)).toBe(tile);
	// The tail's two days
	await days.expectTail("chest", 1, "done");
	expect(await background("chest", 1)).toContain("gradient");
	await page.keyboard.press("Escape");

	await tracker.pressQuick(tracker.quickButton("Move"));
	await page.mouse.move(0, 0);
	expect(await background("chest", -1)).toBe(tile);
	expect(await background("back", -1)).toBe(none);
});
