import { expect } from "@playwright/test";

// The Entry modal (spec: tracker.md "Entry modal", M-1 to M-30) and the pick mode of Duplicate and Move (D-1 to D-8). Accessible
// names follow the M4a brief (#160); #162 builds the modal to them.
export class EntryModal {
	constructor(page) {
		this.page = page;
		this.dialog = page.getByRole("dialog");
		this.title = this.dialog.getByRole("heading", { name: /^(Add|Edit) entry$/ });
		this.notes = this.dialog.getByRole("textbox", { name: "Notes", exact: true });
		this.details = this.dialog.getByRole("list", { name: "Details", exact: true });
		this.addLogButton = this.dialog.getByRole("button", { name: "Add log", exact: true });
		this.addPlanButton = this.dialog.getByRole("button", { name: "Add plan", exact: true });
		this.levelGroup = this.dialog.getByRole("group", { name: "Level", exact: true });
		this.customButton = this.levelGroup.getByRole("button", { name: /^Custom/ });
		this.planNote = this.levelGroup.getByText("Long press a level to plan it");
		this.noneButton = this.levelGroup.getByRole("button", { name: "None", exact: true });
		this.duplicateButton = this.dialog.getByRole("button", { name: "Duplicate", exact: true });
		this.moveButton = this.dialog.getByRole("button", { name: "Move", exact: true });
		this.doneButton = this.dialog.getByRole("button", { name: "Done", exact: true });
		this.savedSign = this.dialog.locator(".entry-saved");

		// The toast after Clear (M-17), an entry that the modal emptied (M-28), a copy or a move (D-7): the status region that holds an Undo button
		this.toast = page
			.getByRole("status")
			.filter({ has: page.getByRole("button", { name: "Undo", exact: true }) });
		this.undoButton = this.toast.getByRole("button", { name: "Undo", exact: true });
		this.dismissButton = this.toast.getByRole("button", { name: "Dismiss", exact: true });

		this.hideToastButton = this.toast.getByRole("button", { name: "Don't show again" });

		// The toast of an Undo that something newer overtook: only Dismiss is left
		this.overtakenToast = page.getByRole("status").filter({ hasText: "Undo restored nothing" });
		this.overtakenDismissButton = this.overtakenToast.getByRole("button", {
			name: "Dismiss",
			exact: true,
		});

		// The warning before overwriting an entry that changed elsewhere (M-24)
		this.warning = page.getByRole("alertdialog", { name: "Overwrite the newer version?" });
		this.overwriteButton = this.warning.getByRole("button", { name: "Overwrite", exact: true });
		this.useNewerButton = this.warning.getByRole("button", {
			name: "Use the newer one",
			exact: true,
		});
		this.warningCancelButton = this.warning.getByRole("button", { name: "Cancel", exact: true });

		// Duplicate (D-1, D-3)
		this.pickBanner = page.getByRole("status").filter({ hasText: "Pick a day to copy to" });
		this.pickCancelButton = this.pickBanner.getByRole("button", { name: "Cancel", exact: true });
		this.confirm = page.getByRole("alertdialog");
		this.replaceButton = this.confirm.getByRole("button", { name: "Replace", exact: true });
		this.confirmCancelButton = this.confirm.getByRole("button", { name: "Cancel", exact: true });

		// Closing couldn't store the last edits (M-30)
		this.saveFailed = page.getByRole("alertdialog", { name: "Your last edits aren't saved" });
	}

	async expectOpen(title) {
		await expect(this.title).toHaveText(title);
	}

	async expectClosed() {
		await expect(this.dialog).toHaveCount(0);
	}

	lines() {
		return this.details.getByRole("listitem");
	}

	line(index) {
		return this.lines().nth(index);
	}

	metric(index, label) {
		return this.line(index).getByRole("spinbutton", { name: label, exact: true });
	}

	/** One of the buttons under the line that change its number (M-31). */
	stepButton(name) {
		return this.details.getByRole("button", { name, exact: true });
	}

	/** Every number box, and every step button, shows its whole text and is inside the screen (M-31, P-27). */
	async expectNumbersFit(area = this.details) {
		const cut = await area.evaluate((group) =>
			[...group.querySelectorAll("input[role=spinbutton], .number-steps__button")]
				.filter((element) => {
					const { left, right } = element.getBoundingClientRect();
					const isInside = left >= 0 && right <= globalThis.innerWidth;
					return !isInside || element.scrollWidth > element.clientWidth;
				})
				.map((element) => element.value || element.textContent)
		);
		expect(cut).toEqual([]);
	}

	done(index) {
		return this.line(index).getByRole("checkbox", { name: "Done", exact: true });
	}

	removeButton(index) {
		return this.line(index).getByRole("button", { name: `Remove line ${index + 1}`, exact: true });
	}

	async fillMetric(index, label, value) {
		await this.metric(index, label).fill(String(value));
	}

	async addLog() {
		await this.addLogButton.click();
	}

	/** The add buttons are whole on the screen now, and not scrolled away (M-6). */
	async expectAddButtonsInView() {
		await expect(this.addLogButton).toBeInViewport({ ratio: 1 });
		await expect(this.addPlanButton).toBeInViewport({ ratio: 1 });
	}

	async addPlan() {
		await this.addPlanButton.click();
	}

	// One button per level, named by its label (the name may carry the recovery too)
	level(label) {
		return this.levelGroup.getByRole("button", { name: label });
	}

	// Tapping a level saves the entry and closes the modal (M-12)
	async tapLevel(label) {
		await this.level(label).click();
	}

	// A long press plans it instead (M-12)
	async longPressLevel(label) {
		await this.level(label).click({ delay: 600 });
	}

	// aria-pressed: "mixed" for planned, "true" for done, "false" otherwise (M-11, M-16)
	async expectLevelState(label, state) {
		await expect(this.level(label)).toHaveAttribute("aria-pressed", state);
	}

	async removeLine(index) {
		await this.dialog
			.getByRole("button", { name: `Remove line ${index + 1}`, exact: true })
			.click();
	}

	async clearLevel() {
		await this.noneButton.click();
	}

	async openCustom() {
		await this.customButton.click();
		const recovery = this.dialog.getByLabel("Recovery", { exact: true });
		await recovery.scrollIntoViewIfNeeded();
		await expect(recovery).toBeInViewport();
	}

	/** Custom and its inputs with their arrows are all in sight (M-15). */
	async expectCustomFits() {
		const row = this.levelGroup.locator(".entry-level__row");
		expect(await row.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
	}

	/** The levels keep their width as Custom's inputs take their place, so they slide out completely (M-15). */
	async expectLevelsSlideWhole() {
		const levels = this.levelGroup.locator(".entry-level__panel").first();
		const width = () => levels.evaluate((e) => e.getBoundingClientRect().width);
		const before = await width();
		await this.openCustom();
		expect(await width()).toBeCloseTo(before, 0);
	}

	async fillIntensity(value) {
		await this.dialog.getByLabel("Intensity", { exact: true }).fill(String(value));
	}

	async expectIntensity(value) {
		await expect(this.dialog.getByLabel("Intensity", { exact: true })).toHaveValue(String(value));
	}

	// Waits out the slide (M-15)
	async expectLevelsShown() {
		await expect(this.noneButton).toBeVisible();
		await this.levelGroup.evaluate((group) =>
			Promise.all(group.getAnimations({ subtree: true }).map((a) => a.finished))
		);
	}

	// Every control of a line, or of the level row, crosses the same horizontal line: none has wrapped (M-10, M-25)
	async expectOneRow(controls) {
		const boxes = await Promise.all((await controls.all()).map((c) => c.boundingBox()));
		expect(boxes.length).toBeGreaterThan(3);
		const top = Math.max(...boxes.map((b) => b.y));
		const bottom = Math.min(...boxes.map((b) => b.y + b.height));
		expect(top).toBeLessThan(bottom);
	}

	// Scrolls the level row like a user does: the last button comes into view (M-10)
	async expectLevelsScroll() {
		await this.level("Custom").hover();
		await this.page.mouse.wheel(500, 0);
		await expect(this.levelGroup.getByRole("button").last()).toBeInViewport({ ratio: 1 });
	}

	// A label longer than its input: it's cut, and the line stays on its row (M-25)
	async expectLongLabelCut() {
		const label = this.line(0).locator("label").first();
		await label.evaluate((e) => (e.textContent = "Repetitions until failure"));
		expect(await label.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
		await this.expectRows();
	}

	/** Details is to the left of Notes, which is above Level (M-27); or else all three are in one column. */
	async expectSections(wide) {
		const box = (name) =>
			this.dialog
				.locator("section")
				.filter({ has: this.page.getByRole("heading", { name, exact: true }) })
				.boundingBox();
		const [notes, details, level] = await Promise.all([box("Notes"), box("Details"), box("Level")]);
		if (wide) {
			expect(details.x + details.width).toBeLessThan(notes.x);
			expect(level.x).toBe(notes.x);
			expect(level.y).toBeGreaterThan(notes.y + notes.height);
		} else {
			expect(details.x).toBe(notes.x);
			expect(details.y).toBeGreaterThan(notes.y + notes.height);
			expect(level.y).toBeGreaterThan(details.y + details.height);
		}
	}

	async expectRows() {
		await this.expectOneRow(this.line(0).locator("input, button"));
		const [remove, card] = await Promise.all([
			this.removeButton(0).boundingBox(),
			this.dialog.boundingBox(),
		]);
		expect(remove.x + remove.width).toBeLessThanOrEqual(card.x + card.width);
		await this.expectOneRow(
			this.levelGroup.getByRole("button").filter({ hasText: /Custom|None|Recovery/ })
		);
		// The modal doesn't scroll sideways; only the level row may
		const wide = await this.dialog.evaluate((dialog) =>
			[dialog, ...dialog.querySelectorAll("div:not(.entry-level__row), ul, li")]
				.filter(
					(e) =>
						e.scrollWidth > e.clientWidth + 1 &&
						["auto", "scroll"].includes(e.computedStyleMap().get("overflow-x").value)
				)
				.map((e) => `${e.className}: ${e.scrollWidth} > ${e.clientWidth}`)
		);
		expect(wide).toEqual([]);
	}

	// Stores the last edits and closes the modal (M-20)
	async close() {
		await this.doneButton.click();
	}

	// The last edit is stored, a moment after it was made (M-20, M-30)
	async expectSaved(saved = true) {
		await expect(this.savedSign).toHaveAttribute("data-shown", String(saved));
	}

	async duplicate() {
		await this.duplicateButton.click();
	}

	async undo() {
		await this.undoButton.click();
	}

	async dismiss() {
		await this.dismissButton.click();
	}

	// The warning shows over the modal, and the keyboard is on its Cancel
	async expectWarning(text) {
		await expect(this.warning).toContainText(text);
		await expect(this.warningCancelButton).toBeFocused();
	}

	// Overwrite and "Use the newer one" ignore presses in the warning's first half second. Needs `page.clock.install()`
	async overwrite() {
		await this.page.clock.fastForward(500);
		await this.overwriteButton.click();
	}

	// Types after each of enough Shift+Tabs to go from the warning through every control of the modal
	async typeBehindWarning(text) {
		for (let i = 0; i < 20; i++) {
			await this.page.keyboard.press("Shift+Tab");
			await this.page.keyboard.type(text);
		}
	}

	async closeWithoutSaving() {
		await this.saveFailed
			.getByRole("button", { name: "Close without saving", exact: true })
			.click();
	}

	async useNewer() {
		await this.page.clock.fastForward(500);
		await this.useNewerButton.click();
	}

	async cancelWarning() {
		await this.warningCancelButton.click();
		await expect(this.warning).toHaveCount(0);
	}

	async expectPicking(picking) {
		await expect(this.pickBanner).toHaveCount(picking ? 1 : 0);
	}

	async cancelPicking() {
		await this.pickCancelButton.click();
	}

	async replace() {
		await this.replaceButton.click();
	}
}
