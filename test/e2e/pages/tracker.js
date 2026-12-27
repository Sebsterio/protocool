import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { TrackerDays } from "./tracker-days.js";

// target-icons.ts
const LOADING_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g opacity=".4"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g></svg>')}`;

// The tracker grid: a sticky column of targets on the left and one column per day.
export class TrackerPage {
	constructor(page) {
		this.page = page;
		this.table = page.getByRole("region", { name: "Tracker table" });
		this.modalTitle = page.getByRole("heading", { name: /^(Add|Edit) entry$/ });
	}

	async goto() {
		await this.page.goto("/");
	}

	async expectVisible() {
		await expect(this.target("Shoulders")).toBeVisible();
	}

	// Not only their places: the images themselves, and not the placeholder that shows while they load
	async expectIconsLoaded() {
		const icons = this.table.locator("img");
		await expect(icons).not.toHaveCount(0);
		await expect
			.poll(() =>
				icons.evaluateAll(
					(all, loading) => all.filter((icon) => !icon.naturalWidth || icon.src === loading).length,
					LOADING_ICON
				)
			)
			.toBe(0);
	}

	/** The icon picker has a different image for every icon: none is a placeholder, a question mark or a stand-in (A-32). */
	async expectWholeIconSet(style, body) {
		await this.target("Shoulders").click();
		await this.page.getByRole("button", { name: "Icon", exact: true }).click();
		const icons = this.page.getByRole("group", { name: "Icon", exact: true }).locator("img");
		await expect
			.poll(() =>
				icons.evaluateAll((all) => {
					const drawn = all.filter((icon) => icon.naturalWidth).map((icon) => icon.src);
					return { repeated: all.length - new Set(drawn).size, isWhole: all.length > 100 };
				})
			)
			.toEqual({ repeated: 0, isWhole: true });
		// A complete fallback would also pass the count. Check one starter and one lazy drawing against the chosen set.
		for (const key of ["shoulders", "squat"]) {
			const svg = await readFile(
				new URL(
					`../../../client/src/assets/icons/target/${style.toLowerCase()}/${body}/${key}.svg`,
					import.meta.url
				),
				"utf8"
			);

			await expect(
				icons.and(
					this.page.getByAltText(key === "shoulders" ? "Shoulders" : "Squat", { exact: true })
				)
			).toHaveAttribute("src", `data:image/svg+xml,${encodeURIComponent(svg)}`);
		}
		await this.page.getByRole("button", { name: "Cancel", exact: true }).click();
		await expect(icons).toHaveCount(0);
	}

	iconUrl(name) {
		return this.target(name).locator("img").getAttribute("src");
	}

	target(name) {
		return this.page.getByRole("button", { name: "Edit " + name, exact: true });
	}

	/** The month over the grid, and the way back to today (T-23). */
	get month() {
		return this.page.locator(".tracker-title").getByRole("heading");
	}

	get todayButton() {
		return this.page.getByRole("button", { name: "Today", exact: true });
	}

	get syncStatus() {
		return this.page.getByRole("button", { name: /^Sync status/ });
	}

	get syncNow() {
		return this.page.getByRole("button", { name: "Sync now" });
	}

	/**
	 * Syncs through the status panel (T-11) and resolves when that run has ended with everything sent and the other
	 * devices' changes checked for.
	 */
	async syncByHand() {
		await this.syncStatus.click();
		const answered = this.page.waitForResponse(
			(response) => new URL(response.url()).pathname === "/api/sync" && response.ok()
		);
		await this.syncNow.click();
		await answered;
		// The button reads "Syncing…" until the run has ended
		await expect(this.syncNow).toBeVisible();
		await expect(this.syncPanel).toContainText(
			"Everything on this device was sent to your account."
		);
		await this.page.keyboard.press("Escape");
	}

	// What the status button opens; a toast has the status role too
	get syncPanel() {
		return this.page.locator(".sync-status__panel");
	}

	/** The last run failed with changes still on the device (T-11), as after an edit made offline. */
	async expectUnsent() {
		await expect(this.syncStatus).toHaveAccessibleName(/ changes? not sent yet$/);
	}

	get showNames() {
		return this.page.getByRole("button", { name: "Show target names" });
	}

	get hideNames() {
		return this.page.getByRole("button", { name: "Hide target names" });
	}

	iconWidth(name) {
		return this.target(name).evaluate(
			(header) => header.querySelector(".tracker-target__icon").getBoundingClientRect().width
		);
	}

	// Scrolls the days smoothly, and returns how many pixels they really moved
	async smoothScroll(pixels) {
		return this.table.evaluate(async (table, left) => {
			// The scrollend of the first centering may still be due
			const frame = () => new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
			for (let i = 0; i < 2; i++) await frame();
			const before = table.querySelector(".tracker-column--today").getBoundingClientRect().left;
			const ended = new Promise((resolve) =>
				table.addEventListener("scrollend", resolve, { once: true })
			);
			table.scrollBy({ left, behavior: "smooth" });
			await ended;
			return before - table.querySelector(".tracker-column--today").getBoundingClientRect().left;
		}, pixels);
	}

	sideWidth() {
		return this.table.evaluate(
			(table) => table.querySelector(".tracker-table__side").getBoundingClientRect().width
		);
	}

	// Whether the name is drawn in full, inside its row header (T-4)
	async expectNameShown(name, shown) {
		const isShown = () =>
			this.target(name).evaluate((header) => {
				const text = header.querySelector(".tracker-target__name");
				const [inner, outer] = [text.getBoundingClientRect(), header.getBoundingClientRect()];
				return (
					inner.height > 0 &&
					text.scrollWidth <= text.clientWidth &&
					inner.left >= outer.left &&
					inner.right <= outer.right
				);
			});
		await expect.poll(isShown).toBe(shown);
	}

	/** The name takes this many lines, all inside its row header, and the rest is cut (T-4). */
	async expectNameLines(name, count) {
		const { lines, isInside, isCut } = await this.target(name).evaluate((header) => {
			const text = header.querySelector(".tracker-target__name");
			const box = text.getBoundingClientRect();
			const outer = header.getBoundingClientRect();
			return {
				lines: box.height / parseFloat(globalThis.getComputedStyle(text).lineHeight),
				isInside: box.top >= outer.top && box.bottom <= outer.bottom,
				isCut: text.scrollHeight > text.clientHeight,
			};
		});
		expect(lines).toBeCloseTo(count, 1);
		expect({ isInside, isCut }).toEqual({ isInside: true, isCut: true });
	}

	todayCell(target) {
		return new TrackerDays(this.page).cell(target, 0);
	}

	async expectCenteredToday(size) {
		await expect(
			new TrackerDays(this.page).today.locator(".tracker-column__cell").first()
		).toHaveCSS("width", size + "px");
		await expect.poll(() => this.todayOffset()).toBeLessThanOrEqual(1);
	}

	todayOffset() {
		return this.table.evaluate((table) => {
			const today = table.querySelector(".tracker-column--today")?.getBoundingClientRect();
			if (!today) return Infinity;
			const left = table.querySelector(".tracker-table__side").getBoundingClientRect().right;
			const right = table.getBoundingClientRect().left + table.clientWidth;
			return Math.abs((today.left + today.right - left - right) / 2);
		});
	}

	async scrollOneDay() {
		const width = await new TrackerDays(this.page).today.evaluate((column) => column.offsetWidth);
		await this.table.evaluate((table, x) => table.scrollBy(x, 0), width);
		await expect.poll(() => this.todayOffset()).toBeCloseTo(width, -1);
	}

	/** The day of the month in the middle of what the sidebar leaves of the table. */
	async middleDate() {
		return this.table.evaluate((table) => {
			const left = table.querySelector(".tracker-table__side").getBoundingClientRect().right;
			const right = table.getBoundingClientRect().left + table.clientWidth;
			const columns = [...table.querySelectorAll(".tracker-table__content .tracker-column")];
			const middle = columns.find((column) => {
				const box = column.getBoundingClientRect();
				return box.left <= (left + right) / 2 && box.right > (left + right) / 2;
			});
			return middle?.querySelector(".tracker-column__head-item:last-child").textContent;
		});
	}

	async columnWidth() {
		return this.table
			.locator(".tracker-table__content .tracker-column")
			.first()
			.evaluate((column) => column.offsetWidth);
	}

	async scrollRows(pixels) {
		await this.table.evaluate((table, y) => table.scrollBy(0, y), pixels);
	}

	/** The dates are at the top of the table, wherever its rows are scrolled to. */
	async expectDatesAtTop() {
		const offset = await this.table.evaluate((table) => {
			const head = table.querySelector(".tracker-column--today .tracker-column__head");
			return head.getBoundingClientRect().top - table.getBoundingClientRect().top;
		});
		expect(Math.abs(offset)).toBeLessThan(1);
	}

	async scrolledRows() {
		return this.table.evaluate((table) => table.scrollTop);
	}

	/** Scrolls the days, and waits until they are drawn. */
	async scrollBy(pixels) {
		await this.table.evaluate(async (table, x) => {
			table.scrollBy(x, 0);
			await new Promise((resolve) =>
				globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))
			);
		}, pixels);
	}

	// Scrolls sideways in small steps; returns the steps after which the days didn't reach both edges of the table
	async scrollToGaps(steps, pixels) {
		return this.table.evaluate(
			async (table, [steps, pixels]) => {
				const frame = () => new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
				const gaps = [];
				for (let step = 1; step <= steps; step++) {
					table.scrollBy(pixels, 0);
					// The scroll event, then the render that it causes
					for (let i = 0; i < 3; i++) await frame();
					const days = table.querySelector(".tracker-table__content").getBoundingClientRect();
					const left = table.querySelector(".tracker-table__side").getBoundingClientRect().right;
					const right = table.getBoundingClientRect().left + table.clientWidth;
					if (days.left > left + 1 || days.right < right - 1) gaps.push(step);
				}
				return gaps;
			},
			[steps, pixels]
		);
	}

	// How far the cell sticks out of the part of the table that the target column, the dates and the edges leave free
	hiddenPart(cell) {
		return cell.evaluate((button) => {
			const table = button.closest(".tracker-table");
			const [box, view] = [button.getBoundingClientRect(), table.getBoundingClientRect()];
			const left = table.querySelector(".tracker-table__side").getBoundingClientRect().right;
			const top = button
				.closest(".tracker-column")
				.querySelector(".tracker-column__head")
				.getBoundingClientRect().bottom;
			return Math.max(
				0,
				left - box.left,
				box.right - view.left - table.clientWidth,
				top - box.top,
				box.bottom - view.top - table.clientHeight
			);
		});
	}

	// The focused cell's target, its distance from today in days, and how much of it is hidden
	async focusedCell() {
		const cell = this.table.locator(".pill:focus");
		const name = (await cell.textContent()).split(", ");
		const today = await this.page.evaluate(() => new Date().toDateString());
		return {
			target: name[0],
			day: Math.round((Date.parse(name[1]) - Date.parse(today)) / 86_400_000),
			hidden: Math.floor(await this.hiddenPart(cell)),
		};
	}

	nextFrame() {
		return this.page.evaluate(
			() => new Promise((resolve) => globalThis.requestAnimationFrame(() => resolve()))
		);
	}

	scrollPosition() {
		return this.table.evaluate((table) => table.scrollLeft);
	}

	async scrollUnderHeaders() {
		const left = (await this.scrollPosition()) + 56;
		await this.table.evaluate((table, x) => table.scrollTo(x, 44), left);
		await expect
			.poll(() => this.table.evaluate((table) => [table.scrollLeft, table.scrollTop]))
			.toEqual([left, 44]);
	}

	// Whether the focus is on the table or in it
	hasFocus() {
		return this.table.evaluate((table) => table.contains(globalThis.document.activeElement));
	}

	isFocused(locator) {
		return locator.evaluate((element) => element === globalThis.document.activeElement);
	}

	async tabTo(locator, key = "Tab") {
		await expect(locator).toBeVisible();
		const focused = locator.and(this.page.locator(":focus"));
		for (let i = 0; i < 200; i++) {
			if (await focused.count()) return;
			await this.page.keyboard.press(key);
		}
		await expect(locator).toBeFocused();
	}

	// Focuses today's cell with the keyboard only (T-12). `tabTo` reaches just the one cell that is the Tab stop
	async keyToToday(target) {
		const cells = this.table.locator(".pill:focus");
		for (let i = 0; i < 30 && !(await cells.count()); i++) await this.page.keyboard.press("Tab");
		const today = this.todayCell(target);
		for (let i = 0; i < 30 && !(await this.isFocused(today)); i++)
			await this.page.keyboard.press("ArrowDown");
		await expect(today).toBeFocused();
	}

	// Opens the Entry modal ("Add entry", M-1) on today's cell and picks a level (which saves and closes, M-12)
	async addEntry({ target, level }) {
		await new TrackerDays(this.page).open(target, 0);
		await expect(this.modalTitle).toHaveText("Add entry");
		// eslint-disable-next-line no-restricted-syntax -- #34: a fixed test label, never user input
		await this.page.getByRole("button", { name: new RegExp(`^${level} Recovery:`) }).click();
		await expect(this.modalTitle).toHaveCount(0);
	}

	/**
	 * The grid ignores the pointer for a moment after Duplicate and Move (Q-14). A hover in that time makes Playwright
	 * scroll the grid until it finds the cell.
	 */
	async expectTakesPointer() {
		await expect(this.table).toHaveCSS("pointer-events", "auto");
	}

	async expectEntry(target) {
		await expect(this.todayCell(target)).toHaveClass(/pill--activity/);
	}

	async expectNoEntry(target) {
		await expect(this.todayCell(target)).not.toHaveClass(/pill--activity/);
	}

	// ---------------- Selection (T-14 to T-17) ----------------

	get selectedPill() {
		return this.table.locator(".pill--selected");
	}

	async selectToday(target) {
		await this.todayCell(target).click();
		await this.expectSelected(target);
	}

	async expectSelected(target) {
		// eslint-disable-next-line no-restricted-syntax -- #34: the target name is escaped
		await expect(this.selectedPill).toHaveAccessibleName(new RegExp("^" + RegExp.escape(target)));
	}

	async expectNoneSelected() {
		await expect(this.selectedPill).toHaveCount(0);
	}

	/** The selected cell's pill, its row's header and its date. */
	async selectedSizes() {
		return this.table.evaluate((table) => {
			const size = (selector) => {
				const { width, height } = table.querySelector(selector).getBoundingClientRect();
				return { width, height };
			};
			return {
				pill: size(".pill--selected"),
				header: size(".tracker-target--selected"),
				date: size(".tracker-column--selected .tracker-column__head"),
				icon: size(".tracker-target--selected .tracker-target__icon"),
			};
		});
	}

	/** The selected row's header holds its icon and its whole name, clear of its edges (T-17). */
	async expectHeaderFits() {
		const gaps = await this.table.evaluate(async (table) => {
			const header = table.querySelector(".tracker-target--selected");
			const moves = header.getAnimations({ subtree: true });
			await Promise.all(moves.map((animation) => animation.finished));
			const outer = header.getBoundingClientRect();
			const [icon, name] = ["icon", "name"].map((part) =>
				header.querySelector(".tracker-target__" + part).getBoundingClientRect()
			);
			return {
				top: icon.top - outer.top,
				left: icon.left - outer.left,
				between: name.top - icon.bottom,
				bottom: outer.bottom - name.bottom,
				name: name.height,
			};
		});
		expect(gaps.top).toBeGreaterThanOrEqual(1);
		expect(gaps.left).toBeGreaterThanOrEqual(1);
		expect(gaps.between).toBeGreaterThanOrEqual(-0.5);
		expect(gaps.bottom).toBeGreaterThanOrEqual(1);
		expect(gaps.name).toBeGreaterThan(8);
	}

	async expectSelectedInView() {
		// It scrolls once a second press can no longer come (T-14)
		await expect.poll(() => this.hiddenPart(this.selectedPill)).toBeLessThan(1);
	}

	/** Presses today's cell at the table's bottom edge twice, at the same point. */
	async doublePressAtBottom(delay, hold) {
		const [column, table] = await Promise.all([
			new TrackerDays(this.page).today.boundingBox(),
			this.table.boundingBox(),
		]);
		await this.page.mouse.move(column.x + column.width / 2, table.y + table.height - 5);
		await this.page.mouse.down();
		await this.page.mouse.up();
		await this.page.waitForTimeout(delay);
		await this.page.mouse.down();
		await this.page.waitForTimeout(hold);
		await this.page.mouse.up();
	}

	/** Touches the cell for longer than a press. */
	async longTouch(cell) {
		await cell.scrollIntoViewIfNeeded();
		const { x, y, width, height } = await cell.boundingBox();
		const point = { x: x + width / 2, y: y + height / 2 };
		const client = await this.page.context().newCDPSession(this.page);
		await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
		await this.page.waitForTimeout(700);
		await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	}

	/** Holds the mouse on the cell for `ms`. */
	async holdMouse(cell, ms) {
		await cell.hover();
		await this.page.mouse.down();
		await this.page.waitForTimeout(ms);
		await this.page.mouse.up();
	}

	// ---------------- Quick bar (Q-6 to Q-13) ----------------

	get quickBar() {
		return this.page.getByRole("region", { name: /^Quick actions: / });
	}

	/** Custom's first input (Q-8). */
	get quickIntensity() {
		return this.quickBar.getByLabel("Intensity", { exact: true });
	}

	get quickActions() {
		return this.quickBar.getByRole("button");
	}

	quickButton(name) {
		return this.quickBar.getByRole("button", { name, exact: true });
	}

	quickLevel(label) {
		// eslint-disable-next-line no-restricted-syntax -- #34: a fixed test label, never user input
		return this.quickBar.getByRole("button", { name: new RegExp(`^${label} Recovery:`) });
	}

	/** The actions: whether they stand in one row, whether it fits, and the names that don't fit in their button. */
	quickRow() {
		return this.quickBar.evaluate((bar) => {
			const buttons = [...bar.querySelectorAll(".quick-bar__action")];
			const row = bar.querySelector(".quick-bar__content");
			return {
				isOneRow: new Set(buttons.map((button) => button.getBoundingClientRect().top)).size === 1,
				fits: row.scrollWidth <= row.clientWidth,
				cut: buttons.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent),
			};
		});
	}

	quickInput(label) {
		return this.quickBar.getByLabel(label, { exact: true });
	}

	get noteBox() {
		return this.quickBar.getByRole("textbox", { name: "Note" });
	}

	/** Selects the focused cell, unless it is, and opens it with Edit, by keyboard. */
	async keyToEdit(key) {
		const edit = this.quickButton("Edit");
		if (!(await this.selectedPill.and(this.page.locator(":focus")).count()))
			await this.page.keyboard.press(key);
		await expect(edit).toBeVisible();
		await this.tabTo(edit);
		await this.page.keyboard.press(key);
	}

	/** How opaque a cell is drawn: the ones that can't be picked are dimmed (D-8). */
	opacity(cell) {
		return cell.evaluate((button) => Number(globalThis.getComputedStyle(button).opacity));
	}

	/** Back at the left end, the tick at the right end, and Custom's inputs whole and centred between them (Q-8). */
	async expectCustomRow() {
		await this.quickBar.evaluate((bar) =>
			Promise.all(bar.getAnimations({ subtree: true }).map((animation) => animation.finished))
		);
		const bar = await this.quickBar.boundingBox();
		const back = await this.quickButton("Back").boundingBox();
		const tick = await this.quickButton("Save level").boundingBox();
		const first = await this.quickButton("−1 Intensity").boundingBox();
		const last = await this.quickButton("+1 Recovery").boundingBox();
		const row = this.quickBar.locator(".entry-level__row");
		expect(await row.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
		expect(back.x - bar.x).toBeCloseTo(bar.x + bar.width - tick.x - tick.width, 0);
		expect((first.x + last.x + last.width) / 2).toBeCloseTo(bar.x + bar.width / 2, 0);
		// They don't spread over a wide bar
		expect(last.x + last.width - first.x).toBeLessThan(280);
	}

	/** × at the left end, the tick at the right end, and the new line's inputs centred and together between them (Q-9). */
	async expectLineRow() {
		await this.quickBar.evaluate((bar) =>
			Promise.all(bar.getAnimations({ subtree: true }).map((animation) => animation.finished))
		);
		const bar = await this.quickBar.boundingBox();
		const cross = await this.quickButton("Discard line").boundingBox();
		const tick = await this.quickButton("Save line").boundingBox();
		const inputs = await this.quickBar.locator(".input").evaluateAll((all) =>
			all.map((input) => {
				const { left, right } = input.getBoundingClientRect();
				return { left, right };
			})
		);
		expect(cross.x - bar.x).toBeCloseTo(bar.x + bar.width - tick.x - tick.width, 0);
		const [first, last] = [inputs[0], inputs.at(-1)];
		expect((first.left + last.right) / 2).toBeCloseTo(bar.x + bar.width / 2, 0);
		expect(last.right - first.left).toBeLessThan(440);
	}

	/** Draws another text as a label in the bar, for its layout. */
	async relabel(label, text) {
		await this.quickBar
			.locator("label", { hasText: label })
			.evaluate((element, text) => (element.textContent = text), text);
	}

	/** Whether a label in the bar is cut with "…" (M-25). */
	async expectLabelCut(label, isCut) {
		const cut = await this.quickBar
			.locator("label", { hasText: label })
			.evaluate((element) => element.scrollWidth > element.clientWidth);
		expect(cut).toBe(isCut);
	}

	/** What Select all would copy from the page. */
	selectAllText() {
		return this.page.evaluate(() => {
			const selection = globalThis.getSelection();
			selection.selectAllChildren(globalThis.document.body);
			const text = selection.toString();
			selection.removeAllRanges();
			return text;
		});
	}

	/** Presses a control of the bar, after the time in which it would count as a double press. */
	async pressQuick(control) {
		await this.page.waitForTimeout(450);
		await control.click();
	}

	/** Clear, Move or Duplicate, which a phone has behind More (Q-6). */
	async pressMore(name) {
		const more = this.quickButton("More");
		await expect(this.quickButton("Edit")).toBeVisible();
		if (await more.count()) await this.pressQuick(more);
		await this.pressQuick(this.quickButton(name));
	}

	get pickBanner() {
		return this.page.getByRole("status").filter({ hasText: /^Pick a day/ });
	}

	get undoButton() {
		return this.page.getByRole("button", { name: "Undo" });
	}

	/** The places of the bar, the sync status' button and the toast, once they no longer move. */
	async bottomBoxes() {
		await this.quickBar.evaluate((bar) =>
			Promise.all(bar.getAnimations().map((animation) => animation.finished))
		);
		const box = (selector) =>
			this.page.evaluate((selector) => {
				const rect = globalThis.document.querySelector(selector)?.getBoundingClientRect();
				if (!rect) return null;
				const { left, right, top, bottom } = rect;
				return { left, right, top, bottom };
			}, selector);
		return {
			bar: await box(".quick-bar"),
			sync: await box(".sync-status__toggle"),
			toast: await box(".toast"),
		};
	}

	// Number of cells with an exercise logged, across all rendered days
	activityCount() {
		return this.page.locator(".pill--activity");
	}
}
