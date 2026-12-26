import { expect } from "@playwright/test";

import { TrackerPage } from "./tracker.js";

// Cells of the tracker grid in any day column, for the Entry modal journeys (#162). A day is an offset from today
// (-2 is two days ago).
// The cell element carries `data-level` ("planned" | "done") and `data-tail` (T-6, T-7); each text line is an element
// with `data-line` ("log" | "plan"), as many as the cell height allows, then a count of the rest, "+2" (T-8, A-20). The markers are the brief's.
export class TrackerDays {
	constructor(page) {
		this.page = page;
		this.today = page.locator(".tracker-column--today");
	}

	column(offset) {
		if (offset === 0) return this.today;
		const axis = offset > 0 ? "following-sibling" : "preceding-sibling";
		return this.today.locator(`xpath=${axis}::*[${Math.abs(offset)}]`);
	}

	cell(target, offset) {
		// eslint-disable-next-line no-restricted-syntax -- #34: the target name is escaped
		const name = new RegExp("^" + RegExp.escape(target) + ", ");
		// Existing journeys also inspect the stored cell behind an open dialog.
		return this.column(offset).getByRole("button", { name, includeHidden: true });
	}

	/** One press: selects the cell, or picks it in the pick mode (T-14, D-1). */
	async press(target, offset) {
		await this.cell(target, offset).click();
	}

	/** A long press by keyboard (T-19). */
	async longPressKey(target, offset) {
		await this.cell(target, offset).press("Shift+Enter");
	}

	/** Presses a button of the quick bar on this cell, which the press before it may have left selected. */
	async pressQuick(target, offset, name) {
		// Closing the Entry modal deselects its cell (T-15), and can still be under way
		await expect(this.page.getByRole("dialog")).toHaveCount(0);
		const cell = this.cell(target, offset);
		if (!(await cell.evaluate((button) => button.matches(".pill--selected"))))
			await this.press(target, offset);
		const tracker = new TrackerPage(this.page);
		await expect(tracker.quickButton("Edit")).toBeVisible();
		// A phone has some behind More (Q-6)
		if (await tracker.quickButton(name).count()) await tracker.quickButton(name).click();
		else await tracker.pressMore(name);
	}

	/** Opens the Entry modal (Q-12). */
	async open(target, offset) {
		await this.pressQuick(target, offset, "Edit");
	}

	/** Deletes the cell's entry (Q-12, M-17). */
	async clear(target, offset) {
		await this.pressQuick(target, offset, "Clear");
		// On a phone the bar goes back to its first view, and takes no press right after that
		await expect(new TrackerPage(this.page).quickButton("Edit")).toBeVisible();
		await this.page.waitForTimeout(450);
	}

	// Duplicates the entry of one cell through its modal, and picks another cell as the destination (D-1, D-7)
	async duplicate(modal, target, offset, toTarget, toOffset) {
		await this.open(target, offset);
		await modal.duplicate();
		await modal.expectPicking(true);
		await this.press(toTarget, toOffset);
		await modal.expectPicking(false);
	}

	/** What forced colours leave of a done level, a tail, the selected cell and today's date: lines. Each is [target, offset]. */
	async expectOutlines({ done, tail, selected }) {
		await expect(this.cell(...done)).toHaveCSS("border-top-style", "solid");
		await expect(this.cell(...tail)).toHaveCSS("border-bottom", /^3px solid/);
		await expect(this.cell(...selected)).toHaveCSS("outline-style", "solid");
		const date = this.today.locator(".tracker-column__head-item").last();
		await expect(date).toHaveCSS("border-top-style", "solid");
	}

	/** How the cell is drawn, once nothing moves: a hovered one differs. */
	async look(target, offset) {
		return this.cell(target, offset).evaluate(async (cell) => {
			await Promise.all(cell.getAnimations().map((animation) => animation.finished));
			const { background, boxShadow, transform } = globalThis.getComputedStyle(cell);
			return { background, boxShadow, transform };
		});
	}

	// The cell's text lines in order, e.g. ["3·10·20", "1·10·20"]
	async lineTexts(target, offset) {
		return this.cell(target, offset).locator("[data-line]").allTextContents();
	}

	// The cell's lines' kinds in order, e.g. ["log", "plan"]
	async lineKinds(target, offset) {
		const lines = this.cell(target, offset).locator("[data-line]");
		return lines.evaluateAll((els) => els.map((el) => el.getAttribute("data-line")));
	}

	async expectLines(target, offset, expected) {
		const cell = this.cell(target, offset);
		await expect(cell.locator("[data-line]")).toHaveText(expected.map(([, text]) => text));
		await expect(cell.locator("[data-line]")).toHaveCount(expected.length);
		for (const [i, [kind]] of expected.entries()) {
			await expect(cell.locator("[data-line]").nth(i)).toHaveAttribute("data-line", kind);
		}
	}

	/** The count of the lines that don't show (T-8). */
	async expectHidden(target, offset, count) {
		await expect(this.cell(target, offset).locator(".pill__more")).toHaveText("+" + count);
	}

	// All the text, the count included, is inside the cell, and no line is cut
	async expectTextFits(target, offset) {
		const cut = await this.cell(target, offset).evaluate((cell) => {
			const box = cell.getBoundingClientRect();
			return [...cell.querySelectorAll(".pill__line, .pill__more")]
				.filter((line) => {
					const { left, right, top, bottom } = line.getBoundingClientRect();
					const isOutside =
						left < box.left || right > box.right || top < box.top || bottom > box.bottom;
					return isOutside || line.scrollWidth > line.clientWidth;
				})
				.map((line) => line.textContent);
		});
		expect(cut).toEqual([]);
	}

	/** The size of the selected cell's text, in px (T-16). */
	async expectSelectedText(target, offset, size) {
		const line = this.cell(target, offset).locator(".pill__line").first();
		const fontSize = () =>
			line.evaluate((e) => parseFloat(globalThis.getComputedStyle(e).fontSize));
		await expect.poll(fontSize).toBeCloseTo(size, 1);
	}

	/** How far the first line's middle is to the right of the pill's, in px (T-8). */
	async textShift(target, offset) {
		return this.cell(target, offset).evaluate((cell) => {
			const middle = ({ left, right }) => (left + right) / 2;
			const line = cell.querySelector(".pill__line").getBoundingClientRect();
			return middle(line) - middle(cell.getBoundingClientRect());
		});
	}

	/** No line runs under the count or the speech bubble (T-8, T-13). */
	async expectSignsClear(target, offset) {
		const covered = await this.cell(target, offset).evaluate((cell) => {
			const signs = [...cell.querySelectorAll(".pill__more, .pill__note")].map((sign) =>
				sign.getBoundingClientRect()
			);
			return [...cell.querySelectorAll(".pill__line")]
				.filter((line) => {
					const { right } = line.getBoundingClientRect();
					return signs.some((sign) => right > sign.left + 0.5);
				})
				.map((line) => line.textContent);
		});
		expect(covered).toEqual([]);
	}

	/** The speech bubble's and the count's distances from the pill's edges, and their sizes, in px. */
	async signs(target, offset) {
		return this.cell(target, offset).evaluate((cell) => {
			const pill = cell.getBoundingClientRect();
			const round = (px) => Math.round(px * 10) / 10;
			const [note, more] = [".pill__note", ".pill__more"].map((name) => cell.querySelector(name));
			const noteBox = note.getBoundingClientRect();
			const result = {
				note: [round(pill.right - noteBox.right), round(noteBox.top - pill.top)],
				noteSize: round(noteBox.width),
			};
			if (!more) return result;
			const moreBox = more.getBoundingClientRect();
			result.more = [round(pill.right - moreBox.right), round(pill.bottom - moreBox.bottom)];
			result.moreSize = round(parseFloat(globalThis.getComputedStyle(more).fontSize));
			return result;
		});
	}

	// A line that is too long, here because its characters are made wide, starts inside the cell and is trimmed at its end
	async expectCutAtEnd(target, offset, text) {
		const line = this.cell(target, offset).locator("[data-line]").first();
		await expect(line).toHaveText(text);
		await expect(line).toHaveCSS("overflow-x", "clip");
		await expect(line).toHaveCSS("text-overflow", "ellipsis");
		const { isCut, isStartShown } = await line.evaluate((el) => {
			el.style.letterSpacing = "1em";
			const range = globalThis.document.createRange();
			range.selectNodeContents(el);
			const start = range.getBoundingClientRect().left;
			const result = {
				isCut: el.scrollWidth > el.clientWidth,
				isStartShown: start >= el.closest(".pill").getBoundingClientRect().left,
			};
			el.style.letterSpacing = "";
			return result;
		});
		expect({ isCut, isStartShown }).toEqual({ isCut: true, isStartShown: true });
	}

	// level: "planned" | "done" | null (no level)
	async expectLevel(target, offset, level) {
		const cell = this.cell(target, offset);
		if (level) await expect(cell).toHaveAttribute("data-level", level);
		else await expect(cell).not.toHaveAttribute("data-level", /.*/);
	}

	// tail: "planned" | "done" | null (no tail)
	async expectTail(target, offset, tail) {
		const cell = this.cell(target, offset);
		if (tail) await expect(cell).toHaveAttribute("data-tail", tail);
		else await expect(cell).not.toHaveAttribute("data-tail", /.*/);
	}

	// The tail is a ::before of its day's cell. In a raised cell, one with the keyboard focus, it is over the pills beside
	// it, and has to stop at their edges. No pill is selected or hovered, which would make it larger
	async expectTailAtPill(target, offset, { raised = false } = {}) {
		await this.page.keyboard.press("Escape");
		await this.page.mouse.move(0, 0);
		const [before, tail, after] = [-1, 0, 1].map((day) => this.cell(target, offset + day));
		await expect(before).not.toHaveClass(/pill--selected/);
		await expect(tail).not.toHaveClass(/pill--selected/);
		if (raised) {
			await before.focus();
			await this.page.keyboard.press("ArrowRight");
			await expect(tail).toBeFocused();
		}
		const gaps = async () => {
			const start = await before.boundingBox();
			const end = await after.boundingBox();
			const [left, right] = await tail.evaluate((cell) => {
				const style = globalThis.getComputedStyle(cell, "::before");
				const rect = cell.getBoundingClientRect();
				return [
					rect.left + cell.clientLeft + parseFloat(style.left),
					rect.right - cell.clientLeft - parseFloat(style.right),
				];
			});
			const [atStart, atEnd] = [left - (start.x + start.width), end.x - right];
			return raised
				? Math.abs(atStart) < 0.5 && Math.abs(atEnd) < 0.5
				: atStart < 0.5 && atEnd < 0.5;
		};
		await expect.poll(gaps).toBe(true);
	}

	async expectEmpty(target, offset) {
		const cell = this.cell(target, offset);
		await expect(cell.locator("[data-line]")).toHaveCount(0);
		await expect(cell).not.toHaveAttribute("data-level", /.*/);
	}
}
