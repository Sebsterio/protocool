// Selecting a cell of the tracker (spec: tracker.md, T-14 to T-18). Sizes and scrolling need a layout, which jsdom doesn't
// have: test/e2e/selection.spec.js checks them.
import { saveAppearance } from "@/data/appearance.ts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	FUTURE,
	NOW,
	PAST,
	ROW,
	SQUATS,
	STRETCH,
	cellButton,
	cellWrapper,
	fixToday,
	line,
	openCell,
	pressEdit,
	setupTracker,
	stored,
} from "./entry-support.js";
import { holdWrites } from "./writes.js";

fixToday();
beforeEach(() => saveAppearance({ cellHeight: 1, targetsExpanded: false }));
afterEach(() => vi.useRealTimers());

const FILLED = [NOW, SQUATS.id, { details: [line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 })] }];
const selectedPills = () => [...globalThis.document.querySelectorAll(".pill--selected")];
const expectSelected = (cell) => expect(selectedPills()).toEqual(cell ? [cell] : []);
const row = (name) => screen.getByRole("button", { name: `Edit ${name}` });
const noDialog = () => expect(screen.queryByRole("dialog")).toBeNull();

describe("Selecting a cell", () => {
	it("T-14: the first press selects one cell, and the second press on it deselects it", async () => {
		const { container, user } = await setupTracker([FILLED]);
		const squats = cellButton(container, NOW, ROW.squats);
		const stretch = cellButton(container, NOW, ROW.stretch);
		await user.click(stretch);
		expectSelected(stretch);
		await user.click(squats);
		expectSelected(squats);
		noDialog();
		await user.click(squats);
		expectSelected(null);
		noDialog();
		await user.dblClick(squats);
		expectSelected(null);
	});

	it("Q-12, T-10, T-15: Edit opens the modal, and closing it gives the focus to the cell and ends the selection", async () => {
		const { container, user } = await setupTracker([FILLED]);
		const cell = cellButton(container, NOW, ROW.squats);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(dialog).toHaveTextContent("squats");
		await user.keyboard("{Escape}");
		await waitFor(noDialog);
		expect(cell).toHaveFocus();
		expectSelected(null);
	});

	it("T-14: a held Enter only selects", async () => {
		const { container, user } = await setupTracker();
		const cell = cellButton(container, NOW, ROW.squats);
		await user.click(cell);
		await user.keyboard("{Escape}");
		await user.keyboard("{Enter>5/}");
		expectSelected(cell);
		noDialog();
	});

	it("T-15: Escape, a press outside the cells and closing the modal end the selection", async () => {
		const { container, user } = await setupTracker();
		const cell = cellButton(container, NOW, ROW.squats);
		const head = container.querySelector(".tracker-column--today .tracker-column__head");
		const table = screen.getByRole("region", { name: "Tracker table" });
		for (const leave of [
			() => user.keyboard("{Escape}"),
			() => user.click(head),
			() => user.click(table),
			() => user.click(globalThis.document.body),
		]) {
			await user.click(cell);
			expectSelected(cell);
			await leave();
			expectSelected(null);
		}
		for (const button of ["Cancel", "Save"]) {
			const dialog = await openCell(user, container, NOW, ROW.squats);
			expectSelected(cell);
			await user.click(within(dialog).getByRole("button", { name: button }));
			await waitFor(noDialog);
			expectSelected(null);
		}
	});

	it("T-15: a press on the sync status or a toast keeps the selection", async () => {
		const { container, user } = await setupTracker([FILLED]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(dialog).getByRole("button", { name: "Delete" }));
		const dismiss = await screen.findByRole("button", { name: "Dismiss" });
		const cell = cellButton(container, NOW, ROW.stretch);
		await user.click(cell);
		await user.click(screen.getByRole("button", { name: /^Sync status/ }));
		await user.click(dismiss);
		expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
		expectSelected(cell);
	});

	it("T-15: the arrow keys move the selection; at the last row, and with Tab, it stays", async () => {
		const { container, user } = await setupTracker();
		const cell = cellButton(container, NOW, ROW.twins);
		await user.click(cell);
		await user.keyboard("{ArrowDown}");
		expectSelected(cell);
		const bar = await screen.findByRole("region", { name: /^Quick actions/ });
		await user.tab();
		expect(within(bar).getAllByRole("button")[0]).toHaveFocus();
		expectSelected(cell);
		await user.tab({ shift: true });
		await user.keyboard("{ArrowUp}");
		const plain = cellButton(container, NOW, ROW.plain);
		expect(plain).toHaveFocus();
		expectSelected(plain);
		await user.keyboard("{ArrowRight}");
		expectSelected(cellButton(container, FUTURE, ROW.plain));
		// Without a selection they only move the focus
		await user.keyboard("{Escape}{ArrowLeft}");
		expect(plain).toHaveFocus();
		expectSelected(null);
	});

	it("T-15, T-5: a press on a row header ends the selection and opens the target", async () => {
		const { container, user } = await setupTracker();
		await user.click(cellButton(container, NOW, ROW.squats));
		await user.click(row("stretch"));
		await screen.findByRole("heading", { name: "Edit Target" });
		expectSelected(null);
	});

	it("T-15, D-1: in the pick mode one press picks, and nothing is selected", async () => {
		const { container, user } = await setupTracker([FILLED]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(dialog).getByRole("button", { name: "Duplicate" }));
		await screen.findByText("Pick a day to copy to");
		expectSelected(null);
		await user.click(cellButton(container, PAST, ROW.squats));
		expect(await screen.findByRole("heading", { name: "Add entry" })).toBeVisible();
		expectSelected(null);
	});

	it("T-17: the row header and the date of the selected cell are marked; the name shows from height 2", async () => {
		const { container, user } = await setupTracker();
		await user.click(cellButton(container, FUTURE, ROW.stretch));
		const column = cellWrapper(container, FUTURE, 0).closest(".tracker-column");
		expect([...container.querySelectorAll(".tracker-column--selected")]).toEqual([column]);
		expect([...container.querySelectorAll(".tracker-target--selected")]).toEqual([row("stretch")]);
		// Height 1: the name shows on hover, unlike in the other rows
		expect(row("stretch")).not.toHaveClass("tracker-target--named");
		expect(row("stretch")).not.toHaveClass("tracker-target--icon-only");
		expect(row("squats")).toHaveClass("tracker-target--icon-only");
		for (const cellHeight of [2, 3]) {
			act(() => saveAppearance({ cellHeight }));
			expect(row("stretch")).toHaveClass("tracker-target--named");
			expect(row("squats")).not.toHaveClass("tracker-target--named");
		}
	});

	it("T-16, T-8: the selected pill shows the lines that fit in 25% of the screen, then a count", async () => {
		const details = Array.from({ length: 20 }, (_, i) => line({ "m-mins": i, "m-warm": false }));
		const { container, user } = await setupTracker([[NOW, STRETCH.id, { details }]]);
		const cell = cellButton(container, NOW, ROW.stretch);
		const count = () => cell.querySelectorAll("[data-line]").length;
		expect(count()).toBe(1);
		await user.click(cell);
		// (25% of 768 px - 18 px of padding) / 18 px a line
		expect(globalThis.innerHeight).toBe(768);
		expect(count()).toBe(9);
		expect(cell.querySelector(".pill__more")).toHaveTextContent("+11");
	});

	it("T-18: the selected cell is announced and marked for assistive technology", async () => {
		const { container, user } = await setupTracker();
		await user.click(cellButton(container, NOW, ROW.squats));
		expect(screen.getByText("Selected: squats, Thu Dec 10 2026")).toHaveAttribute(
			"aria-live",
			"polite"
		);
		const marked = [...container.querySelectorAll("[role=gridcell][aria-selected=true]")];
		expect(marked).toEqual([cellWrapper(container, NOW, ROW.squats)]);
		await user.keyboard("{Escape}");
		expect(screen.queryByText(/^Selected:/)).toBeNull();
	});
});

describe("A long press", () => {
	const hold = (cell, ms, during = () => {}) => {
		vi.useFakeTimers();
		fireEvent.pointerDown(cell, { isPrimary: true, button: 0, pointerType: "touch" });
		during();
		act(() => vi.advanceTimersByTime(ms));
		vi.useRealTimers();
		fireEvent.pointerUp(cell, { isPrimary: true });
		fireEvent.click(cell, { detail: 1 });
	};
	const toast = () => screen.queryByText(/^Long press on/)?.textContent;

	it("T-14: shows which kind it was, and neither selects nor opens", async () => {
		const { container, user } = await setupTracker();
		const cell = cellButton(container, NOW, ROW.squats);
		hold(cell, 500);
		expect(toast()).toBe("Long press on another cell");
		expectSelected(null);

		await user.click(cell);
		hold(cell, 500);
		expect(toast()).toBe("Long press on the selected cell");
		expectSelected(cell);
		noDialog();
		// The next press counts again
		await user.click(cell);
		expectSelected(null);
	});

	it("T-14: a shorter press, or one that moves, isn't long", async () => {
		const { container } = await setupTracker();
		const cell = cellButton(container, NOW, ROW.squats);
		hold(cell, 499);
		expectSelected(cell);
		const other = cellButton(container, NOW, ROW.stretch);
		hold(other, 600, () => fireEvent.pointerMove(other, { clientX: 0, clientY: 11 }));
		hold(other, 600, () => fireEvent.pointerCancel(other));
		expect(toast()).toBeUndefined();
	});

	it("M-17: leaves a toast with Undo alone, also while that is written", async () => {
		const { container, user, seeded } = await setupTracker([FILLED]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(dialog).getByRole("button", { name: "Delete" }));
		const undo = await screen.findByRole("button", { name: "Undo" });
		hold(cellButton(container, NOW, ROW.stretch), 600);
		expect(toast()).toBeUndefined();
		const release = await holdWrites();
		await user.click(undo);
		hold(cellButton(container, NOW, ROW.yoga), 600);
		expect(toast()).toBeUndefined();
		await release();
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]));
	});

	it("T-15, D-1: in the pick mode it picks like any press", async () => {
		const { container, user } = await setupTracker([FILLED]);
		await pressEdit(user, cellButton(container, NOW, ROW.squats));
		const dialog = await screen.findByRole("dialog");
		await user.click(within(dialog).getByRole("button", { name: "Duplicate" }));
		await screen.findByText("Pick a day to copy to");
		hold(cellButton(container, PAST, ROW.squats), 600);
		expect(await screen.findByRole("heading", { name: "Add entry" })).toBeVisible();
		expect(toast()).toBeUndefined();
	});
});
