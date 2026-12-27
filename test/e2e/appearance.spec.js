// Device settings on the built app, with its CSP (A-10, A-11, A-12, A-13; ADR 0036).
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { Appearance } from "./pages/appearance.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { SettingsPage } from "./pages/settings.js";
import { TrackerDays } from "./pages/tracker-days.js";
import { TrackerPage } from "./pages/tracker.js";

// --color-background of each theme, in light and in dark
const BACKGROUNDS = {
	sky: { light: "rgb(245, 249, 254)", dark: "rgb(15, 20, 26)" },
	mint: { light: "rgb(246, 252, 249)", dark: "rgb(14, 21, 19)" },
	ember: { light: "rgb(254, 248, 243)", dark: "rgb(24, 18, 15)" },
};

const LOW_CELLS = { cellHeight: 1 };

// Holds back every request that matches, until release() is called
async function hold(page, url) {
	const held = Promise.withResolvers();
	const requested = Promise.withResolvers();
	await page.route(url, async (route) => {
		requested.resolve();
		await held.promise;
		await route.continue();
	});
	return { requested: requested.promise, release: held.resolve };
}

for (const { name, saved, device, background } of [
	{ name: "nothing saved", device: "dark", background: BACKGROUNDS.sky.dark },
	{
		name: "Mint, Dark",
		saved: { theme: "mint", colorMode: "dark" },
		device: "light",
		background: BACKGROUNDS.mint.dark,
	},
	{
		name: "Ember, Light",
		saved: { theme: "ember", colorMode: "light" },
		device: "dark",
		background: BACKGROUNDS.ember.light,
	},
	{
		name: "Ember, System on a dark device",
		saved: { theme: "ember", colorMode: "system" },
		device: "dark",
		background: BACKGROUNDS.ember.dark,
	},
]) {
	test(`A-13: the first paint has the saved colours: ${name}`, async ({ page }) => {
		const appearance = new Appearance(page);
		await page.emulateMedia({ colorScheme: device });
		if (saved) await appearance.saveBeforeLoad(saved);
		const script = await hold(page, "**/appearance.js");
		const styles = await hold(page, "**/assets/*.css");
		const app = await hold(page, "**/assets/*.js");

		const loaded = page.goto("/");
		await script.requested;
		// Nothing shows before the script that sets the colours has run, nor before the colours themselves are there
		await page.waitForTimeout(300);
		expect(await appearance.hasPainted()).toBe(false);
		script.release();
		await styles.requested;
		await page.waitForTimeout(300);
		expect(await appearance.hasPainted()).toBe(false);

		styles.release();
		await app.requested;
		await appearance.expectBackground(background);
		expect(await appearance.paintedColour()).toBe(background);
		await appearance.expectAppNotStarted();

		app.release();
		await loaded;
		await new AccountPage(page).expectChoices();
		await appearance.expectBackground(background);
	});
}

test("A-11: System follows the device while the app is open", async ({ page }) => {
	const appearance = new Appearance(page);
	await page.emulateMedia({ colorScheme: "light" });
	await appearance.saveBeforeLoad({ theme: "mint", colorMode: "system" });
	const account = new AccountPage(page);
	await account.goto();
	await account.expectChoices();
	await appearance.expectBackground(BACKGROUNDS.mint.light);
	await page.emulateMedia({ colorScheme: "dark" });
	await appearance.expectBackground(BACKGROUNDS.mint.dark);
});

for (const guest of [true, false]) {
	const action = guest ? "leaving guest mode" : "signing out";
	test(`A-13: changes apply immediately and survive reload and ${action}`, async ({ page }) => {
		const account = new AccountPage(page);
		const settings = new SettingsPage(page);
		const appearance = new Appearance(page);
		await page.emulateMedia({ colorScheme: "light" });
		if (guest) {
			await account.goto();
			await account.continueAsGuest();
		} else {
			await account.signUp("Appearance");
		}
		await settings.open();
		await settings.radio("Ember").check();
		await appearance.expectBackground(BACKGROUNDS.ember.light);
		await settings.radio("Dark").check();
		await appearance.expectBackground(BACKGROUNDS.ember.dark);
		await settings.trackerScale.press("Home");
		await settings.setCellHeight(2);
		await page.reload();
		await expect(settings.trackerScale).toHaveValue("70");
		await expect(settings.cellHeight).toHaveValue("2");
		await expect(settings.radio("Ember")).toBeChecked();
		await expect(settings.radio("Dark")).toBeChecked();
		await appearance.expectBackground(BACKGROUNDS.ember.dark);

		await account.open("Account");
		if (guest) {
			await account.leaveGuestButton.click();
			await expect(account.leaveDialog).toContainText(
				"Your theme, mode and tracker settings stay."
			);
			await account.confirmLeaveButton.click();
		} else {
			await account.logOut();
		}
		await account.expectChoices();
		await appearance.expectBackground(BACKGROUNDS.ember.dark);
		await page.reload();
		await account.expectChoices();
		await appearance.expectBackground(BACKGROUNDS.ember.dark);
		await account.continueAsGuest();
		await settings.open();
		await expect(settings.trackerScale).toHaveValue("70");
		await expect(settings.cellHeight).toHaveValue("2");
	});
}

test("A-32: the icon style applies to the tracker, and stays after a reload", async ({ page }) => {
	const account = new AccountPage(page);
	const settings = new SettingsPage(page);
	const tracker = new TrackerPage(page);
	await account.goto();
	await account.continueAsGuest();
	// It leads to the Tracker (A-30). A page load right after the click could come before the choice is saved
	await tracker.expectVisible();
	await tracker.expectIconsLoaded();
	const silhouette = await tracker.iconUrl("Chest");
	await settings.open();
	await expect(settings.radio("Silhouette")).toBeChecked();
	await expect(settings.radio("Minimal (coming soon)")).toBeDisabled();
	await settings.radio("Contour").check();
	await tracker.goto();
	await tracker.expectIconsLoaded();
	const contour = await tracker.iconUrl("Chest");
	expect(contour).not.toBe(silhouette);
	await page.reload();
	await tracker.expectIconsLoaded();
	expect(await tracker.iconUrl("Chest")).toBe(contour);
	await settings.open();
	await expect(settings.radio("Contour")).toBeChecked();
});

test("#361: Settings has two columns on a wide screen, and one on a phone", async ({ page }) => {
	const account = new AccountPage(page);
	const settings = new SettingsPage(page);
	await account.goto();
	await account.continueAsGuest();
	await settings.open();
	await settings.expectColumns(2);
	await page.setViewportSize({ width: 699, height: 800 });
	await settings.expectColumns(1);
});

test("A-10: arrow keys change the choice within each group", async ({ page }) => {
	const account = new AccountPage(page);
	const settings = new SettingsPage(page);
	await account.goto();
	await account.continueAsGuest();
	await settings.open();
	await settings.radio("Sky").press("ArrowRight");
	await expect(settings.radio("Mint")).toBeFocused();
	await expect(settings.radio("Mint")).toBeChecked();
	await expect(settings.radio("System")).toBeChecked();
	await settings.radio("System").press("ArrowDown");
	await expect(settings.radio("Light")).toBeFocused();
	await expect(settings.radio("Light")).toBeChecked();
	await expect(settings.radio("Mint")).toBeChecked();
});

test("A-19, A-13, T-2: the tracker scale survives reload and today opens centered at each scale", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const settings = new SettingsPage(page);
	const tracker = new TrackerPage(page);
	await new Appearance(page).startWith(LOW_CELLS);
	await account.goto();
	await account.continueAsGuest();
	for (const [scale, width, keys] of [
		[70, 102.188, ["Home"]], // 102.2, in the 64ths of a px that the browser counts in
		[150, 219, ["End"]],
		[100, 146, Array(5).fill("ArrowLeft")],
	]) {
		await settings.open();
		for (const key of keys) await settings.trackerScale.press(key);
		await expect(settings.trackerScale).toHaveValue(String(scale));
		await new App(page).goTo("Tracker");
		await tracker.expectCenteredToday(width);
		if (scale === 150) {
			await page.reload();
			await tracker.expectCenteredToday(width);
		}
	}
});

test("A-19, A-13, T-2: rescaling in another tab centers today after sideways scrolling", async ({
	page,
	context,
	watch,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await new Appearance(page).startWith(LOW_CELLS);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectCenteredToday(146);
	await tracker.scrollOneDay();
	const second = await context.newPage();
	watch(second);
	await second.goto("/settings");
	const settings = new SettingsPage(second);
	await settings.trackerScale.press("End");
	await tracker.expectCenteredToday(219);
});

for (const width of [1280, 360]) {
	test(`T-8, T-16, A-19, A-20, #453: the pill's text fits at every scale and cell height, ${width} px wide`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 740 });
		const account = new AccountPage(page);
		const settings = new SettingsPage(page);
		const days = new TrackerDays(page);
		const modal = new EntryModal(page);
		await new Appearance(page).startWith(LOW_CELLS);
		await account.goto();
		await account.continueAsGuest();
		await new TrackerPage(page).expectVisible();
		const LINES = ["12·10·100", "100·10·100", "10·10·10", "12·10·100"];
		// Without a level, with a planned one, whose dashed border takes room, and with a done one (#453)
		for (const [offset, level] of [
			[0, null],
			[1, "Hard"],
			[-1, "Hard"],
		]) {
			await days.open("Chest", offset);
			for (let i = 0; i < 4; i++) {
				await (offset < 0 ? modal.addLog() : modal.addPlan());
				const values = LINES[i].split("·");
				for (const [k, label] of ["sets", "reps", "kg"].entries())
					await modal.fillMetric(i, label, values[k]);
			}
			await modal.notes.fill("Heavy day");
			await (level ? modal.tapLevel(level) : modal.close());
			await modal.expectClosed();
		}
		for (const lines of [1, 2, 3]) {
			await settings.open();
			await settings.setCellHeight(lines);
			await settings.trackerScale.press("Home");
			for (let scale = 70; scale <= 150; scale += 20) {
				await settings.open();
				if (scale > 70) for (let i = 0; i < 2; i++) await settings.trackerScale.press("ArrowRight");
				await expect(settings.trackerScale).toHaveValue(String(scale));
				await new App(page).goTo("Tracker");
				await new TrackerPage(page).expectVisible();
				for (const offset of [0, 1, -1]) {
					const kind = offset < 0 ? "log" : "plan";
					await days.expectLines(
						"Chest",
						offset,
						LINES.slice(0, lines).map((text) => [kind, text])
					);
					await days.expectHidden("Chest", offset, 4 - lines);
					await days.expectTextFits("Chest", offset);
					await days.expectSignsClear("Chest", offset);
				}
				await days.press("Chest", 0);
				await days.expectSelectedText("Chest", 0, (14 * 1.3 * scale) / 100);
				await days.expectTextFits("Chest", 0);
				await days.expectSignsClear("Chest", 0);
				await days.press("Chest", 1);
				await days.expectSelectedText("Chest", 1, (14 * 1.3 * scale) / 100);
				await days.expectTextFits("Chest", 1);
				await days.expectSignsClear("Chest", 1);
			}
		}

		await days.open("Chest", 0);
		for (const label of ["sets", "reps", "kg"]) await modal.fillMetric(0, label, 999); // the most it takes
		await modal.close();
		await modal.expectClosed();
		await settings.open();
		await settings.trackerScale.press("Home");
		await new App(page).goTo("Tracker");
		await new TrackerPage(page).expectVisible();
		await days.expectTextFits("Chest", 0);
		await days.expectSignsClear("Chest", 0);
		await days.expectCutAtEnd("Chest", 0, "999·999·999");

		// A count of two digits, and a note
		await days.open("Chest", 0);
		for (let i = 0; i < 10; i++) await modal.addLog();
		await modal.notes.fill("A note");
		await modal.close();
		await modal.expectClosed();
		await days.expectHidden("Chest", 0, 11);
		await days.expectSignsClear("Chest", 0);
	});
}

test("T-8, T-16: on a phone the longest line fits in the selected cell without smaller text, and a short one is near the middle", async ({
	page,
}) => {
	await page.setViewportSize({ width: 360, height: 740 });
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const editor = new ProtocolEditor(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await new Appearance(page).startWith(LOW_CELLS);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await tracker.target("Chest").click();
	await editor.openTargetTab("Metrics");
	await editor.setMetric(1, "Large number", 99999);
	await editor.saveTarget();
	for (const [offset, values] of [
		[0, [99999, 100, 100]],
		[-1, [3, 8, 20]],
	]) {
		await days.open("Chest", offset);
		await modal.addLog();
		for (const [i, label] of ["sets", "reps", "kg"].entries())
			await modal.fillMetric(0, label, values[i]);
		await modal.notes.fill("A note");
		await modal.tapLevel("Hard");
		await modal.expectClosed();
	}

	await days.expectSignsClear("Chest", -1);
	// Half of the 9.5 px that the middle of the room beside the signs is off
	const shift = await days.textShift("Chest", -1);
	expect(shift).toBeLessThan(-3.5);
	expect(shift).toBeGreaterThan(-6);

	await days.press("Chest", 0);
	await days.expectSelectedText("Chest", 0, 14 * 1.3);
	await days.expectLines("Chest", 0, [["log", "99999·100·100"]]);
	await days.expectTextFits("Chest", 0);
	await days.expectSignsClear("Chest", 0);
});

test("T-13, T-16: in the Vivid skin the signs are in the same place in every cell, and the speech bubble is larger in the selected one", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await new Appearance(page).startWith({ ...LOW_CELLS, trackerSkin: "vivid" });
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	// Without a level (so with plans, M-32), planned and done
	for (const [offset, level] of [
		[0, null],
		[1, "Hard"],
		[-1, "Hard"],
	]) {
		await days.open("Chest", offset);
		for (let i = 0; i < 3; i++) await (offset < 0 ? modal.addLog() : modal.addPlan());
		await modal.notes.fill("A note");
		await (level ? modal.tapLevel(level) : modal.close());
		await modal.expectClosed();
	}
	await page.mouse.move(0, 0); // a hovered cell is larger
	const signs = { noteSize: 13, moreSize: 11, more: [4.5, 4] };
	const expectSigns = (offset, expected) =>
		expect.poll(() => days.signs("Chest", offset)).toEqual(expected);
	await expectSigns(0, { ...signs, note: [4.5, 4] });
	await expectSigns(-1, { ...signs, note: [4.5, 4] });
	await expectSigns(1, { ...signs, note: [3.5, 2.5] });

	await days.press("Chest", -1);
	await expect.poll(async () => (await days.signs("Chest", -1)).noteSize).toBe(15.6);
	await page.keyboard.press("Escape");

	// A phone's narrow days, where the signs of a cell without a level are nearer the side
	await page.setViewportSize({ width: 390, height: 740 });
	await expectSigns(0, { ...signs, note: [3.5, 4], more: [3.5, 4] });
	await expectSigns(-1, { ...signs, note: [4.5, 4] });
});

test("A-19: on a phone the days reach both edges while scrolling, at the largest scale", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const settings = new SettingsPage(page);
	const tracker = new TrackerPage(page);
	await page.setViewportSize({ width: 360, height: 740 });
	await new Appearance(page).startWith(LOW_CELLS);
	await account.goto();
	await account.continueAsGuest();
	await settings.open();
	await settings.trackerScale.press("End");
	await new App(page).goTo("Tracker");
	await tracker.expectCenteredToday(153);
	expect(await tracker.scrollToGaps(30, 17)).toEqual([]);
	expect(await tracker.scrollToGaps(60, -17)).toEqual([]);
});

for (const [width, columnWidth] of [
	[1280, 146],
	[360, 102],
]) {
	test(`T-4, A-13, T-2: the target column expands, keeps the middle day and survives reload, ${width} px wide`, async ({
		page,
	}) => {
		const account = new AccountPage(page);
		const tracker = new TrackerPage(page);
		await page.setViewportSize({ width, height: 740 });
		await new Appearance(page).startWith({ ...LOW_CELLS, targetsExpanded: false });
		await account.goto();
		await account.continueAsGuest();
		await tracker.expectCenteredToday(columnWidth);
		await tracker.expectNameShown("Chest", false);
		const icon = await tracker.iconWidth("Chest");

		await tracker.showNames.click();
		await tracker.expectNameShown("Chest", true);
		await tracker.expectCenteredToday(columnWidth);
		expect(await tracker.iconWidth("Chest")).toBeCloseTo(icon * 0.7, 0);
		expect(await tracker.sideWidth()).toBeLessThanOrEqual(Math.min(width * 0.3, 250));
		await page.reload();
		await tracker.expectNameShown("Chest", true);
		await tracker.expectCenteredToday(columnWidth);
		expect(await tracker.scrollToGaps(30, 17)).toEqual([]);
		expect(await tracker.scrollToGaps(60, -17)).toEqual([]);

		await tracker.hideNames.click();
		await tracker.expectNameShown("Chest", false);
	});
}

test("T-4, A-20: a long name in the wide sidebar is cut with an ellipsis at each cell height", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const settings = new SettingsPage(page);
	const tracker = new TrackerPage(page);
	const editor = new ProtocolEditor(page);
	await page.setViewportSize({ width: 360, height: 740 });
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await editor.goto("standard");
	await editor.expectOpen();
	await editor.editTarget("Chest");
	const name = "Hip mobility, ankles, shoulders and lower back";
	await editor.targetName().fill(name);
	await editor.saveTarget();
	await new App(page).goTo("Tracker");
	for (const lines of [1, 2, 3]) {
		await settings.open();
		await settings.setCellHeight(lines);
		await new App(page).goTo("Tracker");
		await tracker.expectNameLines(name, lines === 1 ? 2 : 3);
	}
});

for (const [width, height] of [
	[375, 553],
	[667, 375],
]) {
	test(`#423, T-16: the dates stay when the last row is scrolled to or selected (${width} x ${height})`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		const account = new AccountPage(page);
		const tracker = new TrackerPage(page);
		await account.goto();
		await account.continueAsGuest();
		await tracker.expectVisible();
		await tracker.scrollRows(5000);
		expect(await tracker.scrolledRows()).toBeGreaterThan(100);
		await tracker.expectDatesAtTop();
		await tracker.selectToday("Stretching");
		await tracker.expectSelectedInView();
		await tracker.expectDatesAtTop();
	});
}

for (const [width, height] of [
	[440, 956],
	[412, 1004],
]) {
	test(`P-8, A-20: the starter protocol's rows scroll on a large phone (${width} x ${height})`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		const account = new AccountPage(page);
		const tracker = new TrackerPage(page);
		await account.goto();
		await account.continueAsGuest();
		await tracker.expectVisible();
		await tracker.scrollRows(5000);
		expect(await tracker.scrolledRows()).toBeGreaterThan(0);
	});
}

test("T-3, T-4: the target column's width correction doesn't stop a scroll in progress", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	await new Appearance(page).startWith(LOW_CELLS);
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectCenteredToday(146);
	expect(await tracker.smoothScroll(260)).toBeCloseTo(260, -1);
});

test("T-23: the month follows the days and Today brings today back", async ({ page }) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	await page.clock.setFixedTime(new Date("2026-03-12T12:00:00Z"));
	await new Appearance(page).startWith({ cellHeight: 1 });
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	await expect(tracker.month).toHaveText("March");
	await tracker.expectCenteredToday(146);

	for (let day = 0; day < 20; day++) await tracker.scrollBy(146);
	await expect(tracker.month).toHaveText("April");

	await tracker.todayButton.click();
	await expect(tracker.month).toHaveText("March");
	await tracker.expectCenteredToday(146);
	await expect(tracker.todayButton).toBeFocused();

	// The table still follows the window: narrower columns on a phone, with the same day in the middle
	await tracker.scrollBy(146 * 3);
	await expect(tracker.middleDate()).resolves.toBe("15");
	for (const [width, columnWidth] of [
		[1200, 146],
		[390, 102],
		[1280, 146],
	]) {
		await page.setViewportSize({ width, height: 400 });
		await expect(days.cell("Shoulders", 0)).toHaveCount(1);
		await expect.poll(() => tracker.columnWidth()).toBe(columnWidth);
		await expect.poll(() => tracker.middleDate()).toBe("15");
	}

	// Today leaves the rows where they are
	await tracker.scrollRows(100);
	await tracker.todayButton.click();
	await tracker.expectCenteredToday(146);
	expect(await tracker.scrolledRows()).toBe(100);

	await tracker.todayButton.focus();
	await page.keyboard.press("Tab");
	await expect(tracker.hideNames).toBeFocused();
});

test("T-7, A-24: in the Vivid skin, a tail starts at the pill, also after another pill or in a cell with lines", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const tracker = new TrackerPage(page);
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await new Appearance(page).saveBeforeLoad({ trackerSkin: "vivid" });
	await account.goto();
	await account.continueAsGuest();
	await tracker.expectVisible();
	const add = async (target, offset, level) => {
		await days.open(target, offset);
		if (level) await modal.tapLevel(level);
		else {
			await modal.addPlan(); // with only logs it would have a level (M-32)
			await modal.close();
		}
		await modal.expectClosed();
	};
	await add("Shoulders", -1, "Hard");
	await days.expectTailAtPill("Shoulders", 0);
	await days.expectTailAtPill("Shoulders", 0, { raised: true });

	await add("Shoulders", 0, null);
	await days.expectTail("Shoulders", 0, "done");
	await days.expectTailAtPill("Shoulders", 0);
	await days.expectTailAtPill("Shoulders", 0, { raised: true });

	// The second pill has no recovery, so the first one's tail goes on after it
	await add("Chest", -2, "Hard");
	await add("Chest", -1, "Light");
	await days.expectTail("Chest", 0, "done");
	await days.expectTailAtPill("Chest", 0);
});

test("A-20: the Cell height slider advances one line at a time with the keyboard", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const settings = new SettingsPage(page);
	await account.goto();
	await account.continueAsGuest();
	await settings.open();
	await expect(settings.cellHeight).toHaveAttribute("aria-valuetext", "1 line");
	for (const text of ["2 lines", "3 lines", "3 lines"]) {
		await settings.cellHeight.press("ArrowRight");
		await expect(settings.cellHeight).toHaveAttribute("aria-valuetext", text);
	}
	await settings.cellHeight.press("Home");
	await expect(settings.cellHeight).toHaveAttribute("aria-valuetext", "1 line");
});
