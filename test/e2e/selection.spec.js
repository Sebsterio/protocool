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
	test(`T-16, T-17: the selected pill, its row's header and its date grow by half, at cell height ${cellHeight}`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		await new Appearance(page).saveBeforeLoad({ cellHeight, trackerScale: 120 });
		await openAsGuest(page);
		const height = (cellHeight * 18 + 18) * 1.2;
		const width = 108;
		for (const target of ["cardio", "chest", "calves"]) {
			await tracker.selectToday(target);
			const { pill, header, date } = await tracker.selectedSizes();
			expect(pill.width).toBeCloseTo(width * 1.5, 0);
			expect(pill.height).toBeCloseTo(height * 1.5, 0);
			expect(header.height).toBeCloseTo(height * 1.5, 0);
			expect(date.width).toBeCloseTo(width * 1.5, 0);
			await tracker.expectSelectedInView();
		}
		// The days haven't moved, nor the columns' widths
		await tracker.expectCenteredToday(width);
	});
}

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
	await modal.save();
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

test("T-16: scrolling back to the selected cell doesn't move the grid", async ({ page }) => {
	const tracker = new TrackerPage(page);
	await page.setViewportSize({ width: 390, height: 760 });
	await openAsGuest(page);
	await tracker.selectToday("chest");
	await tracker.expectSelectedInView();
	await page.waitForTimeout(500); // past the scroll into view
	const start = await tracker.todayOffset();
	// Far enough that the cell isn't drawn any more
	await tracker.scrollToGaps(60, 20);
	await tracker.expectNoneSelected();
	await tracker.scrollToGaps(60, -20);
	expect(await tracker.todayOffset()).toBeCloseTo(start, 0);
	await tracker.expectSelected("chest");
});

test("T-14: a double press opens a cell that is partly out of view", async ({ page }) => {
	const tracker = new TrackerPage(page);
	const modal = new EntryModal(page);
	await page.setViewportSize({ width: 390, height: 300 });
	await openAsGuest(page);
	await tracker.doublePressAtBottom();
	await modal.expectOpen("Add entry");
});

test("T-14, T-15: a touch selects, a second opens, and a long touch shows the toast", async ({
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
	await tracker.expectToast("Long press on another cell");
	await tracker.expectSelected("chest");
	await days.cell("chest", 0).tap();
	await modal.expectOpen("Add entry");
	await context.close();
});
