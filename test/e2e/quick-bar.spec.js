// The tracker's quick bar on a real layout and by keyboard (Q-6 to Q-14). What each action writes is in
// client/test/component/quick-bar.test.jsx.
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

for (const viewport of [
	{ width: 1280, height: 800 },
	{ width: 360, height: 640 },
]) {
	test(`Q-6, T-11: the bar is centred, and the sync status and the toast are above it, ${viewport.width} px wide`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		const days = new TrackerDays(page);
		await page.setViewportSize(viewport);
		await openAsGuest(page);
		await days.press("Chest", 0);
		await tracker.pressQuick(tracker.quickButton("Log/Plan"));
		await tracker.pressQuick(tracker.quickButton("Save line"));
		await days.expectLines("Chest", 0, [["plan", "3·10·20"]]);

		const { bar, sync } = await tracker.bottomBoxes();
		expect(bar.bottom).toBeCloseTo(viewport.height, 0);
		expect((bar.left + bar.right) / 2).toBeCloseTo(viewport.width / 2, 0);
		expect(bar.right - bar.left).toBeCloseTo(Math.min(viewport.width, 576), 0);
		expect(sync.bottom).toBeLessThan(bar.top);

		await tracker.pressQuick(tracker.quickButton("Done"));
		await days.expectLines("Chest", 0, [["log", "3·10·20"]]);
		await expect(tracker.undoButton).toBeVisible();
		const { toast } = await tracker.bottomBoxes();
		expect(toast.bottom).toBeLessThan(bar.top);
		expect(toast.left).toBeLessThanOrEqual(sync.left);
		expect(toast.top).toBeLessThanOrEqual(sync.top);
		expect(toast.right).toBeGreaterThanOrEqual(sync.right);
		expect(toast.bottom).toBeGreaterThanOrEqual(sync.bottom);

		await tracker.undoButton.click();
		await days.expectLines("Chest", 0, [["plan", "3·10·20"]]);
		await tracker.expectSelected("Chest");
	});
}

for (const [width, height, cellHeight] of [
	[360, 500, 3],
	[667, 375, 3], // a phone on its side (#423)
	[844, 390, 3],
])
	test(`T-16, Q-6: a cell in the last row scrolls clear of the bar (${width} x ${height})`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		await page.setViewportSize({ width, height });
		await new Appearance(page).saveBeforeLoad({ cellHeight });
		await openAsGuest(page);
		await tracker.selectToday("Stretching");
		const { bar } = await tracker.bottomBoxes();
		const pillBottom = async () => {
			const pill = await tracker.selectedPill.boundingBox();
			return pill.y + pill.height;
		};
		await expect.poll(pillBottom).toBeLessThanOrEqual(bar.top);
		await tracker.expectSelectedInView();
	});

test("T-12, Q-6 to Q-10: the quick actions work by keyboard", async ({ page }) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	await openAsGuest(page);
	await tracker.keyToToday("Shoulders");
	await page.keyboard.press("Enter");
	await tracker.expectSelected("Shoulders");

	// Tab goes from the cell to the bar
	await expect(tracker.quickButton("Move")).toBeVisible();
	await page.keyboard.press("Tab");
	for (const name of ["Clear", "Move", "Duplicate", "Edit"]) {
		await expect(tracker.quickButton(name)).toBeFocused();
		await page.keyboard.press("Tab");
	}
	await expect(tracker.quickButton("Note")).toBeFocused();
	await page.keyboard.press("Tab");
	await page.keyboard.press("Enter");
	await expect(tracker.quickButton("Back")).toBeFocused();
	await tracker.tabTo(tracker.quickLevel("Medium"));
	await page.keyboard.press("Enter");
	await days.expectLevel("Shoulders", 0, "done");
	await expect(tracker.quickButton("Level")).toBeFocused();

	await page.keyboard.press("Tab");
	await page.keyboard.press("Enter");
	await expect(tracker.quickButton("Discard line")).toBeFocused();
	await tracker.tabTo(tracker.quickInput("reps"));
	await page.keyboard.type("12");
	await page.keyboard.press("Enter");
	await days.expectLines("Shoulders", 0, [["plan", "3·12·20"]]);
	await expect(tracker.quickButton("Log/Plan")).toBeFocused();

	// Escape leaves the new line first, and then the selection
	await page.keyboard.press("Enter");
	await expect(tracker.quickButton("Discard line")).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(tracker.quickButton("Log/Plan")).toBeFocused();
	await page.keyboard.press("Escape");
	await tracker.expectNoneSelected();
	await expect(tracker.quickBar).toHaveCount(0);
	await expect(tracker.todayCell("Shoulders")).toBeFocused();
});

test("Q-6, Q-9: a double press on Log/Plan only opens it", async ({ page }) => {
	const tracker = new TrackerPage(page);
	await page.setViewportSize({ width: 360, height: 640 });
	await openAsGuest(page);
	await tracker.selectToday("Chest");
	await tracker.pressQuick(tracker.quickButton("Level"));
	await tracker.pressQuick(tracker.quickButton("Back"));
	await page.waitForTimeout(450);
	await tracker.quickButton("Log/Plan").dblclick();
	await expect(tracker.quickButton("Save line")).toBeVisible();
	await new TrackerDays(page).expectEmpty("Chest", 0);
});

test("D-8, T-10, T-15: an entry moves to another day by keyboard, only within its row, and Undo brings it back", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	await openAsGuest(page);
	await tracker.addEntry({ target: "Chest", level: "Medium" });
	await days.expectLevel("Chest", 0, "done");
	await expect(tracker.todayCell("Chest")).toBeFocused();

	await page.keyboard.press("Enter");
	await tracker.expectSelected("Chest");
	await tracker.tabTo(tracker.quickButton("Move"));
	await page.keyboard.press("Enter");
	await expect(tracker.pickBanner).toContainText("Pick a day to move to");
	await expect(tracker.todayCell("Chest")).toBeFocused();
	expect(await tracker.opacity(days.cell("Back", 1))).toBeLessThan(0.5);
	expect(await tracker.opacity(days.cell("Chest", 1))).toBe(1);

	// A press in another row does nothing
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("Enter");
	await expect(tracker.pickBanner).toBeVisible();
	await page.keyboard.press("ArrowUp");
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("Enter");
	await days.expectLevel("Chest", 1, "planned");
	await days.expectEmpty("Chest", 0);
	await expect(tracker.pickBanner).toHaveCount(0);
	await tracker.expectSelected("Chest");
	await expect(days.cell("Chest", 1)).toBeFocused();

	await tracker.undoButton.click();
	await days.expectLevel("Chest", 0, "done");
	await days.expectEmpty("Chest", 1);
});

test("#390, D-7: a double tap on Duplicate only starts the pick, also with a cell under the bar", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	await page.setViewportSize({ width: 360, height: 500 });
	await new Appearance(page).saveBeforeLoad({ cellHeight: 3 });
	await openAsGuest(page);
	await tracker.addEntry({ target: "Chest", level: "Medium" });
	await tracker.selectToday("Chest");
	await page.waitForTimeout(700); // the bar takes presses by then
	await tracker.pressQuick(tracker.quickButton("More"));
	await page.waitForTimeout(450);
	await tracker.quickButton("Duplicate").dblclick({ delay: 30 });
	await expect(tracker.pickBanner).toBeVisible();
	await page.waitForTimeout(500);
	await expect(tracker.pickBanner).toBeVisible();
	await expect(tracker.syncPanel).toBeHidden(); // its button comes down into the bar's place
	await expect(tracker.activityCount()).toHaveCount(1);
});

test("D-7, T-10: after the question about a filled day, the focus goes to the cell that is selected", async ({
	page,
	context,
	watch,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await openAsGuest(page);
	await tracker.addEntry({ target: "Chest", level: "Medium" });
	await days.open("Chest", -1);
	await modal.notes.fill("There");
	await modal.close();
	await modal.expectClosed();

	const ask = async () => {
		await tracker.selectToday("Chest");
		await tracker.quickButton("Duplicate").click();
		await days.press("Chest", -1);
		await expect(modal.confirm).toBeVisible();
	};
	await ask();
	await modal.replaceButton.click();
	await days.expectLevel("Chest", -1, "done");
	await expect(days.cell("Chest", -1)).toBeFocused();

	// The source is deleted in another tab meanwhile, so nothing is written
	await ask();
	const page2 = await context.newPage();
	watch(page2);
	const days2 = new TrackerDays(page2);
	await page2.goto("/");
	await new TrackerPage(page2).expectVisible();
	await days2.clear("Chest", 0);
	await days2.expectEmpty("Chest", 0);
	await modal.replaceButton.click();
	await expect(modal.confirm).toHaveCount(0);
	await tracker.expectSelected("Chest");
	await expect(tracker.todayCell("Chest")).toBeFocused();
});

for (const [width, count, fits] of [
	[320, 7, false],
	[360, 7, true],
	[700, 9, true],
	[1280, 9, true],
]) {
	test(`Q-6: the ${count} actions ${fits ? "fit in" : "scroll sideways in"} one row, ${width} px wide`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		await page.setViewportSize({ width, height: 640 });
		await openAsGuest(page);
		await tracker.selectToday("Chest");
		await expect(tracker.quickActions).toHaveCount(count);
		expect(await tracker.quickRow()).toEqual({ isOneRow: true, fits, cut: [] });
		if (fits) return;
		// Close is in sight from the start, and an action that gets the focus isn't under it (Q-14)
		const close = tracker.quickButton("Close");
		await expect(close).toBeInViewport({ ratio: 0.98 });
		const input = tracker.quickButton("Log/Plan");
		await tracker.tabTo(input);
		// Not 1: the browser scrolls by whole pixels, and the widths are fractions
		await expect(input).toBeInViewport({ ratio: 0.98 });
		const [inputBox, closeBox] = [await input.boundingBox(), await close.boundingBox()];
		expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(closeBox.x + 1);
	});
}

for (const [width, name, fromRight] of [
	[390, "the sync status", 42],
	[1280, "a cell", 0],
])
	test(`#390: the second tap of a double tap on Close doesn't press ${name} under it, ${width} px wide`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		await page.setViewportSize({ width, height: 600 });
		await new Appearance(page).saveBeforeLoad({ cellHeight: 3 });
		await openAsGuest(page);
		await tracker.selectToday("Chest");
		await page.waitForTimeout(700); // the bar takes presses by then
		const close = await tracker.quickButton("Close").boundingBox();
		const x = fromRight ? width - fromRight : close.x + close.width / 2;
		expect(x).toBeGreaterThan(close.x);
		const y = close.y + close.height / 2;
		await page.mouse.dblclick(x, y);
		await page.waitForTimeout(500);
		await expect(tracker.quickBar).toHaveCount(0);
		await tracker.expectNoneSelected();
		await expect(tracker.syncPanel).toBeHidden();
		await expect(tracker.todayCell("Chest")).toBeFocused();
		// It is only for a moment
		await page.mouse.click(x, y);
		await expect(fromRight ? tracker.syncPanel : tracker.quickBar).toBeVisible();
	});

test("Q-14: on a phone, Close is where the finger is after a quick action", async ({ page }) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	await page.setViewportSize({ width: 390, height: 760 });
	await openAsGuest(page);
	await tracker.selectToday("Chest");
	await tracker.pressQuick(tracker.quickButton("Log/Plan"));
	const ok = await tracker.quickButton("Save line").boundingBox();
	const point = [ok.x + ok.width / 2, ok.y + ok.height / 2];
	await page.waitForTimeout(450);
	// A double tap on the tick, and then a tap at the same place
	await page.mouse.dblclick(...point);
	await days.expectLines("Chest", 0, [["plan", "3·10·20"]]);
	await tracker.expectSelected("Chest");
	await page.waitForTimeout(450);
	await page.mouse.click(...point);
	await tracker.expectNoneSelected();
	await expect(tracker.quickBar).toHaveCount(0);

	await tracker.selectToday("Chest");
	await tracker.pressMore("Clear");
	await days.expectEmpty("Chest", 0);
	await expect(tracker.quickButton("Close")).toBeVisible();
});

test("Q-13, T-22: a long press set to Note opens the note over the page's end, by keyboard too", async ({
	page,
}) => {
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	await page.setViewportSize({ width: 360, height: 640 });
	await new Appearance(page).saveBeforeLoad({ longPress: "note", longPressSelected: "note" });
	await openAsGuest(page);
	await days.longPressKey("Calves", 0);
	await expect(tracker.noteBox).toBeFocused();
	await page.keyboard.type("Slow\nand steady");

	// The higher bar still leaves the cell and the sync status in view
	const { bar, sync } = await tracker.bottomBoxes();
	expect(sync.bottom).toBeLessThan(bar.top);
	await expect
		.poll(async () => {
			const cell = await tracker.todayCell("Calves").boundingBox();
			return cell.y + cell.height;
		})
		.toBeLessThanOrEqual(bar.top);

	await tracker.tabTo(tracker.quickButton("Save note"));
	await page.keyboard.press("Enter");
	await expect(tracker.noteBox).toHaveCount(0);
	await expect(tracker.todayCell("Calves")).toBeFocused();
	await page.keyboard.press("Shift+Enter");
	await expect(tracker.noteBox).toHaveValue("Slow\nand steady");
});

test("Q-13, T-14: the note keeps the focus as the finger or the mouse button that opened it lifts", async ({
	browser,
	baseURL,
	watch,
}) => {
	for (const options of [
		{ hasTouch: true, isMobile: true, viewport: { width: 390, height: 667 } },
		// So low that the grid scrolls under the held button
		{ viewport: { width: 1280, height: 420 } },
	]) {
		const context = await browser.newContext({ baseURL, ...options });
		const page = await context.newPage();
		watch(page);
		const tracker = new TrackerPage(page);
		const cell = new TrackerDays(page).cell("Calves", 0);
		await new Appearance(page).saveBeforeLoad({ longPress: "note" });
		await openAsGuest(page);
		if (options.hasTouch) await tracker.longTouch(cell);
		else await tracker.holdMouse(cell, 1200);
		await page.waitForTimeout(400); // for the click that must not come
		await expect(tracker.noteBox).toBeFocused();
		await context.close();
	}
});

test("M-31, T-11: on a phone, a number's step buttons are above the inputs, and nothing moves under the finger", async ({
	browser,
	baseURL,
	watch,
}) => {
	const context = await browser.newContext({
		baseURL,
		hasTouch: true,
		isMobile: true,
		viewport: { width: 360, height: 640 },
	});
	const page = await context.newPage();
	watch(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	await openAsGuest(page);
	await days.cell("Chest", 0).tap();
	await page.waitForTimeout(700); // the bar takes presses by then
	await tracker.quickButton("Log/Plan").tap();
	await page.waitForTimeout(450);

	const reps = tracker.quickInput("reps");
	const before = await reps.boundingBox();
	await reps.tap();
	const plus = tracker.quickButton("+5 reps");
	await expect(plus).toBeVisible();
	await expect(reps).not.toBeFocused(); // or the on-screen keyboard would open
	expect(await reps.boundingBox()).toEqual(before);
	const { bar, sync } = await tracker.bottomBoxes();
	const button = await plus.boundingBox();
	expect(button.y).toBeGreaterThanOrEqual(bar.top);
	expect(button.y + button.height).toBeLessThanOrEqual(before.y);
	expect(sync.bottom).toBeLessThan(bar.top);

	await page.waitForTimeout(550);
	await plus.tap();
	await expect(reps).toHaveValue("15");
	await expect(reps).not.toBeFocused();
	await reps.tap();
	await expect(reps).toBeFocused();

	// The tick takes the first tap, although the row goes
	await tracker.quickButton("Save line").tap();
	await expect.poll(() => days.lineTexts("Chest", 0)).toHaveLength(1);
	expect((await days.lineTexts("Chest", 0))[0]).toContain("15");

	// After the first tap, Enter stores the line too, and Escape goes back
	await page.waitForTimeout(450);
	await tracker.quickButton("Log/Plan").tap();
	await page.waitForTimeout(450);
	await reps.tap();
	await expect(plus).toBeVisible();
	await page.keyboard.press("Enter");
	await expect.poll(() => days.lineTexts("Chest", 0)).toHaveLength(2);
	await page.waitForTimeout(450);
	await tracker.quickButton("Log/Plan").tap();
	await page.waitForTimeout(450);
	await reps.tap();
	await expect(plus).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(tracker.quickButton("Edit")).toBeVisible();
	await context.close();
});

for (const lines of [1, 2])
	test(`M-31: on a phone, a box in the entry stays under the finger as its step buttons come, with ${lines} lines`, async ({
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
		const modal = new EntryModal(page);
		await openAsGuest(page);
		await new TrackerDays(page).open("Chest", 0);
		for (let i = 0; i < lines; i++) await modal.addPlan();
		const box = modal.metric(lines - 1, "reps");
		const { x, y, width, height } = await box.boundingBox();
		const point = [x + width / 2, y + height * 0.7];
		await page.touchscreen.tap(...point);
		await expect(modal.stepButton("+1 reps")).toBeVisible();
		await page.waitForTimeout(700); // the row has scrolled into view, and takes presses
		expect((await box.boundingBox()).y).toBeCloseTo(y, 0);
		await expect(modal.doneButton).toBeInViewport({ ratio: 1 });
		await page.touchscreen.tap(...point);
		await expect(box).toBeFocused();
		await expect(box).toHaveValue("10");

		await page.setViewportSize({ width: 660, height: 360 }); // the phone is turned
		await expect(modal.doneButton).toBeInViewport({ ratio: 1 });
		await context.close();
	});

test("M-31: the entry's dialog and lines stay in place as the step buttons come and go", async ({
	page,
}) => {
	const modal = new EntryModal(page);
	await page.setViewportSize({ width: 390, height: 760 });
	await openAsGuest(page);
	await new TrackerDays(page).open("Chest", 0);
	await modal.addPlan();
	const plus = modal.stepButton("+1 reps");
	const { y } = await modal.dialog.boundingBox();
	for (let i = 0; i < 3; i++) {
		await modal.metric(0, "reps").click();
		await expect(plus).toBeVisible();
		await modal.notes.click();
		await expect(plus).toHaveCount(0);
	}
	expect((await modal.dialog.boundingBox()).y).toBeCloseTo(y, 0);
	// Also when the line goes with its row
	await modal.addPlan();
	await modal.metric(1, "reps").click();
	await expect(plus).toBeVisible();
	await modal.removeButton(1).click();
	await expect(plus).toHaveCount(0);
	expect((await modal.dialog.boundingBox()).y).toBeCloseTo(y, 0);

	// From a line to a lower one, which the row above it leaves in place while the lines have room to scroll
	for (let i = 0; i < 12; i++) await modal.addPlan();
	await modal.metric(9, "reps").scrollIntoViewIfNeeded();
	await modal.metric(6, "reps").click();
	await expect(plus).toBeVisible();
	const next = modal.metric(7, "reps");
	const before = await next.boundingBox();
	await next.click();
	await page.waitForTimeout(100); // the row of the line above has gone
	await expect(plus).toHaveCount(1);
	expect((await next.boundingBox()).y).toBeCloseTo(before.y, 0);
});

test.describe("on a touch screen", () => {
	test.use({ hasTouch: true });

	test("T-16, #423: on a phone on its side, the selected cell stays clear of the bar as the bar gets higher", async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		await page.setViewportSize({ width: 844, height: 390 });
		// Vivid's higher rows leave too little room for it here (#442)
		await new Appearance(page).saveBeforeLoad({ cellHeight: 3, trackerSkin: "classic" });
		await openAsGuest(page);
		await tracker.selectToday("Stretching");
		const room = async () => {
			const { bar } = await tracker.bottomBoxes();
			const pill = await tracker.selectedPill.boundingBox();
			return bar.top - pill.y - pill.height;
		};
		await expect.poll(room).toBeGreaterThanOrEqual(0);
		await page.waitForTimeout(700); // the bar takes presses
		for (const [view, back] of [
			["Level", "Back"],
			["Note", "Discard changes to the note"],
		]) {
			await tracker.quickButton(view).click();
			await expect(tracker.quickButton("Edit")).toHaveCount(0);
			await expect.poll(room).toBeGreaterThanOrEqual(0);
			await page.waitForTimeout(700);
			await tracker.quickButton(back).click();
			await page.waitForTimeout(700);
		}

		// It grows twice: for the line, and for a number's step buttons
		await tracker.quickButton("Log/Plan").click();
		await page.waitForTimeout(700);
		const { bar: before } = await tracker.bottomBoxes();
		await tracker.quickInput("mins").tap();
		await expect.poll(async () => (await tracker.bottomBoxes()).bar.top).toBeLessThan(before.top);
		await expect.poll(room).toBeGreaterThanOrEqual(0);
	});
});

test("#423: on a phone on its side the form scrolls inside the entry's dialog, and Done stays in sight", async ({
	page,
}) => {
	const modal = new EntryModal(page);
	await page.setViewportSize({ width: 667, height: 331 });
	await openAsGuest(page);
	await new TrackerDays(page).open("Chest", 0);
	await modal.addPlan();
	await expect(modal.doneButton).toBeInViewport({ ratio: 1 });
});

for (const [width, height] of [
	[667, 331], // a phone on its side
	[320, 332], // as with a 200% font size, where the whole dialog scrolls
])
	test(`M-31, #423: a box in the entry stays under the finger on a low screen (${width} x ${height})`, async ({
		browser,
		baseURL,
		watch,
	}) => {
		const context = await browser.newContext({
			baseURL,
			hasTouch: true,
			isMobile: true,
			viewport: { width, height },
		});
		const page = await context.newPage();
		watch(page);
		const modal = new EntryModal(page);
		await openAsGuest(page);
		await new TrackerDays(page).open("Chest", 0);
		for (let i = 0; i < 3; i++) await modal.addPlan();
		await modal.metric(0, "reps").tap();
		await expect(modal.stepButton("+1 reps")).toBeVisible();
		await page.waitForTimeout(700); // the row takes presses
		const box = modal.metric(1, "reps");
		// Not at the lower edge, where the step buttons need the room. The day's name moves it: "Sat" is wider than "Fri"
		await box.evaluate((e) => e.scrollIntoView({ block: "center" }));
		const { x, y, width: w, height: h } = await box.boundingBox();
		const point = [x + w / 2, y + h * 0.7];
		await page.touchscreen.tap(...point);
		await page.waitForTimeout(700); // it can have moved a little, where there is no room to scroll
		await page.touchscreen.tap(...point);
		await expect(box).toBeFocused();
		await context.close();
	});

for (const width of [360, 1000])
	test(`Q-8, M-15: Custom's inputs are whole and centred between Back and the tick, ${width} px wide`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		const days = new TrackerDays(page);
		await page.setViewportSize({ width, height: 740 });
		await openAsGuest(page);
		await days.press("Chest", 0);
		await tracker.pressQuick(tracker.quickButton("Level"));
		await tracker.pressQuick(tracker.quickButton("Custom"));
		await tracker.expectCustomRow();
		await tracker.pressQuick(tracker.quickButton("+1 Intensity"));
		await tracker.pressQuick(tracker.quickButton("Save level"));
		await expect(tracker.quickButton("Level")).toBeVisible();
		await days.expectLevel("Chest", 0, "done");
	});

for (const width of [360, 1000])
	test(`Q-9, M-25, A-33: a new line's inputs are centred between × and the tick, and no control's text can be selected, ${width} px wide`, async ({
		page,
	}) => {
		const tracker = new TrackerPage(page);
		await page.setViewportSize({ width, height: 740 });
		await openAsGuest(page);
		await tracker.selectToday("Chest");
		await tracker.pressQuick(tracker.quickButton("Log/Plan"));
		await tracker.expectLineRow();
		await tracker.expectLabelCut("reps", false);
		const text = await tracker.selectAllText();
		expect(text).not.toMatch(/Sets|Reps|Done/i);
		expect(text).toContain(await tracker.month.textContent());
		// One long label takes the room that the short ones leave
		await tracker.relabel("reps", "Repetitions done");
		await tracker.expectLineRow();
		await tracker.expectLabelCut("Repetitions done", width < 700);
	});
