import { expect } from "@playwright/test";

// Cells of the tracker grid in any day column, for the Entry modal journeys (#162). A day is an offset from today
// (-2 is two days ago). Rows line up by index across the side column and the day columns, as in TrackerPage.
// The cell element carries `data-level` ("planned" | "done") and `data-tail` (T-6, T-7); each text line is an element
// with `data-line` ("log" | "plan"), at most 3, then an element with the text "…" (T-8). The markers are the brief's.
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

	async rowOf(target) {
		const names = await this.page
			.locator(".tracker-column--side .tracker-target")
			.allTextContents();
		const row = names.indexOf(target);
		if (row < 0) throw new Error(`No target "${target}" in: ${names.join(", ")}`);
		return row;
	}

	async cell(target, offset) {
		const row = await this.rowOf(target);
		return this.column(offset).locator(".tracker-column__cell").nth(row).locator(".entry");
	}

	async open(target, offset) {
		await (await this.cell(target, offset)).click();
	}

	// Duplicates the entry of one cell through its modal, and picks another cell as the destination (D-1)
	async duplicate(modal, target, offset, toTarget, toOffset) {
		await this.open(target, offset);
		await modal.duplicate();
		await modal.expectPicking(true);
		await this.open(toTarget, toOffset);
		await modal.expectPicking(false);
	}

	// The cell's text lines in order, e.g. ["3-10-20", "1-10-20"]
	async lineTexts(target, offset) {
		return (await this.cell(target, offset)).locator("[data-line]").allTextContents();
	}

	// The cell's lines' kinds in order, e.g. ["log", "plan"]
	async lineKinds(target, offset) {
		const lines = (await this.cell(target, offset)).locator("[data-line]");
		return lines.evaluateAll((els) => els.map((el) => el.getAttribute("data-line")));
	}

	async expectLines(target, offset, expected) {
		const cell = await this.cell(target, offset);
		await expect(cell.locator("[data-line]")).toHaveText(expected.map(([, text]) => text));
		await expect(cell.locator("[data-line]")).toHaveCount(expected.length);
		for (const [i, [kind]] of expected.entries()) {
			await expect(cell.locator("[data-line]").nth(i)).toHaveAttribute("data-line", kind);
		}
	}

	// level: "planned" | "done" | null (no level)
	async expectLevel(target, offset, level) {
		const cell = await this.cell(target, offset);
		if (level) await expect(cell).toHaveAttribute("data-level", level);
		else await expect(cell).not.toHaveAttribute("data-level", /.*/);
	}

	// tail: "planned" | "done" | null (no tail)
	async expectTail(target, offset, tail) {
		const cell = await this.cell(target, offset);
		if (tail) await expect(cell).toHaveAttribute("data-tail", tail);
		else await expect(cell).not.toHaveAttribute("data-tail", /.*/);
	}

	async expectEmpty(target, offset) {
		const cell = await this.cell(target, offset);
		await expect(cell.locator("[data-line]")).toHaveCount(0);
		await expect(cell).not.toHaveAttribute("data-level", /.*/);
	}
}
