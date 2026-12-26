// The entry's note in the quick bar (spec: tracker.md, Q-13; how it opens: T-20 to T-22).
import { saveAppearance } from "@/data/appearance.ts";
import { db } from "@/data/db.ts";
import { updateEntry } from "@/data/entries.ts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	MEDIUM_LEVEL,
	NOW,
	ROW,
	SQUATS,
	STRETCH,
	cellButton,
	dayDate,
	fixToday,
	holdCellRead,
	line,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";
import { failWrites } from "./writes.js";

fixToday();
beforeEach(() => {
	saveAppearance({ cellHeight: 3, secondPress: "deselect", longPress: "note" });
	// Each look at the clock comes a second after the last one, so that no press comes too soon to count
	let now = 0;
	vi.spyOn(performance, "now").mockImplementation(() => (now += 1000));
});
afterEach(() => vi.restoreAllMocks());

const LOG = line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 });
const ENTRY = { details: [LOG], level: MEDIUM_LEVEL, notes: "Slow" };

const bar = () => screen.queryByRole("region", { name: /^Quick actions: / });
const box = () => screen.queryByRole("textbox", { name: "Note" });
const ok = () => within(bar()).getByRole("button", { name: "Save note" });
const discard = () => within(bar()).getByRole("button", { name: "Discard changes to the note" });
const warning = () => screen.findByRole("alertdialog");
const inWarning = async (name) => within(await warning()).getByRole("button", { name });
const longPress = (cell) => {
	cell.focus();
	fireEvent.keyDown(cell, { key: "Enter", shiftKey: true });
};
/** The tracker with the squats cell's note open. */
const setup = async (entry) => {
	const tracker = await setupTracker(entry ? [[NOW, SQUATS.id, entry]] : []);
	const cell = cellButton(tracker.container, NOW, ROW.squats);
	longPress(cell);
	await screen.findByRole("textbox", { name: "Note" });
	return { ...tracker, cell };
};
const changeElsewhere = async (entry) => {
	const date = dayDate(NOW);
	await updateEntry(date, SQUATS.id, () => ({ date, targetId: SQUATS.id, ...entry }));
	await settleIo();
};

describe("The note in the quick bar", () => {
	it("Q-13, T-22: Note selects the cell, and its box holds the note, ready to write on", async () => {
		const { user, cell } = await setup(ENTRY);
		expect(cell).toHaveClass("pill--selected");
		expect(box()).toHaveValue("Slow");
		expect(box()).toHaveFocus();
		expect(
			within(bar())
				.getAllByRole("button")
				.map((button) => button.getAttribute("aria-label"))
		).toEqual(["Discard changes to the note", "Save note"]);
		await user.keyboard(" and{Enter}steady");
		expect(box()).toHaveValue("Slow and\nsteady");
		await user.click(ok());
		await waitFor(() => expect(box()).toBeNull());
		// Only the note changes, and the actions are back
		expect(await stored(NOW, SQUATS.id)).toMatchObject({ ...ENTRY, notes: "Slow and\nsteady" });
		expect(within(bar()).getByRole("button", { name: "Clear" })).toBeVisible();
		expect(cell).toHaveFocus();
	});

	it("Q-13, T-20: after a note that replaced another view of the bar, the focus is on the cell", async () => {
		saveAppearance({ longPressSelected: "note" });
		const { container, user } = await setupTracker([[NOW, SQUATS.id, ENTRY]]);
		const cell = cellButton(container, NOW, ROW.squats);
		await user.click(cell);
		await waitFor(() => expect(bar()).not.toBeNull());
		await user.click(within(bar()).getByRole("button", { name: "Level" }));
		longPress(cell);
		await waitFor(() => expect(box()).toHaveFocus());
		await user.click(ok());
		await waitFor(() => expect(box()).toBeNull());
		expect(cell).toHaveFocus();
	});

	it("Q-13, T-15: Note on another cell shows that cell's note, and drops what was typed", async () => {
		const { container, user } = await setup(ENTRY);
		await user.keyboard("er");
		longPress(cellButton(container, NOW, ROW.stretch));
		await waitFor(() => expect(box()).toHaveValue(""));
		expect(box()).toHaveFocus();
		await user.keyboard("Hips");
		await user.click(ok());
		await waitFor(() => expect(box()).toBeNull());
		expect((await stored(NOW, STRETCH.id)).notes).toBe("Hips");
		expect((await stored(NOW, SQUATS.id)).notes).toBe("Slow");
	});

	it("Q-13, T-19: the Enter that opened the note writes no lines while it is held", async () => {
		const { user } = await setup(ENTRY);
		expect(fireEvent.keyDown(box(), { key: "Enter", repeat: true })).toBe(false);
		fireEvent.keyUp(box(), { key: "Shift" });
		expect(fireEvent.keyDown(box(), { key: "Enter", repeat: true })).toBe(false);
		fireEvent.keyUp(box(), { key: "Enter" });
		await user.keyboard("{Enter>3/}");
		expect(box()).toHaveValue("Slow\n\n\n");
	});

	it("Q-13, Q-12: Note right after Edit keeps the modal closed", async () => {
		saveAppearance({ secondPress: "note", longPress: "nothing" });
		const { container, user } = await setupTracker([[NOW, SQUATS.id, ENTRY]]);
		const cell = cellButton(container, NOW, ROW.squats);
		await user.click(cell);
		const read = holdCellRead();
		await user.click(await screen.findByRole("button", { name: "Edit" }));
		await user.click(cell);
		await read.release();
		expect(await screen.findByRole("textbox", { name: "Note" })).toHaveValue("Slow");
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("Q-13, Q-12: the tick right after a long press set to Edit keeps the modal closed", async () => {
		const { user, cell } = await setup(ENTRY);
		await user.keyboard("er");
		act(() => saveAppearance({ longPressSelected: "edit" }));
		const read = holdCellRead();
		longPress(cell);
		await user.click(ok());
		await waitFor(() => expect(box()).toBeNull());
		await read.release();
		expect(screen.queryByRole("dialog")).toBeNull();
		expect((await stored(NOW, SQUATS.id)).notes).toBe("Slower");
	});

	it("Q-13: × and Escape discard the change and bring the actions back", async () => {
		const { user, cell } = await setup(ENTRY);
		for (const leave of [() => user.click(discard()), () => user.keyboard("{Escape}")]) {
			await user.keyboard("!");
			await leave();
			expect(box()).toBeNull();
			expect(cell).toHaveClass("pill--selected");
			longPressSelected(cell);
			expect(box()).toHaveValue("Slow");
		}
		expect((await stored(NOW, SQUATS.id)).notes).toBe("Slow");
	});

	it("Q-13, M-22: an emptied note is saved, and an entry with nothing else is deleted", async () => {
		const { user } = await setup({ notes: "Slow" });
		await user.clear(box());
		await user.keyboard("  ");
		await user.click(ok());
		await waitFor(() => expect(box()).toBeNull());
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
	});

	it("Q-13, M-22: the tick on an empty cell with nothing written writes nothing", async () => {
		const { user } = await setup();
		await user.click(ok());
		expect(box()).toBeNull();
		expect(await db.entries.count()).toBe(0);
	});

	it("Q-13, M-3: a note has at most 1000 characters", async () => {
		await setup();
		fireEvent.change(box(), { target: { value: "x".repeat(1200) } });
		expect(box().value).toHaveLength(1000);
	});

	it("Q-13: the tick warns when the note changed elsewhere, Cancel keeps the text, Overwrite saves it", async () => {
		const { user } = await setup(ENTRY);
		await user.keyboard("er");
		await changeElsewhere({ ...ENTRY, notes: "Fast" });
		expect(box()).toHaveValue("Slower");
		await user.click(ok());
		expect(await warning()).toHaveTextContent("The note of squats");
		await user.click(await inWarning("Cancel"));
		expect(box()).toHaveValue("Slower");
		expect(ok()).toHaveFocus();
		expect((await stored(NOW, SQUATS.id)).notes).toBe("Fast");

		await user.click(ok());
		await user.click(await inWarning("Overwrite"));
		await waitFor(() => expect(box()).toBeNull());
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(await stored(NOW, SQUATS.id)).toMatchObject({ ...ENTRY, notes: "Slower" });
	});

	it("Q-13: warns again when the note changed yet again, and Escape closes only the question", async () => {
		const { user } = await setup(ENTRY);
		await user.keyboard("er");
		await changeElsewhere({ ...ENTRY, notes: "Fast" });
		await user.click(ok());
		await warning();
		await changeElsewhere({ ...ENTRY, notes: "Faster" });
		await user.click(await inWarning("Overwrite"));
		await waitFor(async () => expect(await warning()).toHaveTextContent(/again/));
		expect((await stored(NOW, SQUATS.id)).notes).toBe("Faster");
		await user.keyboard("{Escape}");
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(box()).toHaveValue("Slower");
	});

	it("Q-13, Q-11: a change elsewhere to the rest of the entry is kept, without a question", async () => {
		const { user } = await setup(ENTRY);
		await changeElsewhere({ ...ENTRY, details: [LOG, LOG] });
		await user.keyboard("er");
		await user.click(ok());
		await waitFor(() => expect(box()).toBeNull());
		expect(await stored(NOW, SQUATS.id)).toMatchObject({ details: [LOG, LOG], notes: "Slower" });
	});

	it("ADR 0034: a write that fails keeps the box and its text", async () => {
		const { user } = await setup(ENTRY);
		await user.keyboard("er");
		failWrites();
		await user.click(ok());
		expect(await screen.findByRole("alert")).toBeVisible();
		expect(box()).toHaveValue("Slower");
	});
});

/** The selected cell runs the other function, which a test sets to Note as well. */
function longPressSelected(cell) {
	act(() => saveAppearance({ longPressSelected: "note" }));
	longPress(cell);
}
