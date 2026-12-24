// Opening a tracker cell, or picking it as Duplicate's destination, reads its entry at that moment (#212, audit A2-01):
// what the grid has loaded decides nothing, and nothing opens until the read is back. The reads are held, not timed.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import Tracker from "@/containers/tracker";

import { flushIo } from "../unit/support/async.ts";

import {
	AHEAD,
	NOW,
	PAST,
	ROW,
	SQUATS,
	STRETCH,
	cellButton,
	entryRecords,
	findEdit,
	fixToday,
	holdCellRead,
	line,
	openCell,
	pressEdit,
	scrollAhead,
	seedEntry,
	seedTracker,
	setupTracker,
	stored,
} from "./entry-support.js";
import { renderAt } from "./render.jsx";

fixToday();
afterEach(() => vi.restoreAllMocks());

const BANNER = "Pick a day to copy to";
const squats = (offset, notes) => [
	offset,
	SQUATS.id,
	{ details: [line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 }, offset <= 0)], notes },
];
const source = squats(NOW, "source");
const far = squats(AHEAD, "far ahead");

const button = (scope, name) => within(scope).getByRole("button", { name });
const notesOf = (dialog) => within(dialog).getByRole("textbox", { name: "Notes" });
const heading = (dialog) => within(dialog).getByRole("heading", { level: 2 });
const nothingOpen = () => {
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(screen.queryByRole("alertdialog")).toBeNull();
};
const startDuplicate = async (user, container) => {
	const dialog = await openCell(user, container, NOW, ROW.squats);
	await user.click(button(dialog, "Duplicate"));
	await screen.findByText(BANNER);
	nothingOpen();
};

/**
 * Clicks `cell` after the held read's result was applied and before React renders it, when the grid is still
 * clickable. `act` would render the result first, so this runs without it, as in a browser.
 */
const clickBeforeRender = async (read, cell) => {
	const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
	globalThis.IS_REACT_ACT_ENVIRONMENT = false;
	try {
		await read.releaseUnrendered();
		nothingOpen();
		cell.dispatchEvent(new globalThis.MouseEvent("click", { bubbles: true, cancelable: true }));
		// Turns of the event loop for a second read, which must not happen, and its render
		await flushIo();
	} finally {
		globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
	}
};

describe("Opening a cell", () => {
	it("M-1: an occupied cell outside the loaded range opens its entry, and Save keeps it", async () => {
		const { container, user, seeded } = await setupTracker([far]);
		const cell = scrollAhead(container, ROW.squats);
		expect(cell).toHaveAccessibleName(/, empty$/); // drawn as empty
		await pressEdit(user, cell);

		const dialog = await screen.findByRole("dialog");
		expect(heading(dialog)).toHaveTextContent("Edit entry");
		expect(notesOf(dialog)).toHaveValue("far ahead");
		await user.click(button(dialog, "Save"));
		await waitFor(nothingOpen);
		expect(await stored(AHEAD, SQUATS.id)).toEqual(seeded[0]);
	});

	it("M-1: nothing opens while the cell's entry is read", async () => {
		const { container, user } = await setupTracker([far]);
		const cell = scrollAhead(container, ROW.squats);
		const read = holdCellRead();
		await pressEdit(user, cell);
		nothingOpen();

		await read.release();
		expect(heading(screen.getByRole("dialog"))).toHaveTextContent("Edit entry");
	});

	it("M-5: an empty cell opens with no lines once the read says it is empty", async () => {
		const { container, user } = await setupTracker();
		const read = holdCellRead();
		await pressEdit(user, cellButton(container, NOW, ROW.squats));
		nothingOpen();

		await read.release();
		const dialog = screen.getByRole("dialog");
		expect(heading(dialog)).toHaveTextContent("Add entry");
		expect(within(dialog).queryAllByRole("listitem")).toHaveLength(0);
	});

	it("#212: a failed read shows the alert and opens nothing; the next click works", async () => {
		const { container, user } = await setupTracker([far]);
		const cell = scrollAhead(container, ROW.squats);
		const read = holdCellRead();
		await pressEdit(user, cell);
		await read.fail("The database is gone");

		expect(screen.getByText("The database is gone")).toBeVisible();
		nothingOpen();
		await user.click(await findEdit());
		expect(notesOf(await screen.findByRole("dialog"))).toHaveValue("far ahead");
	});

	it("#212: a second click while the first is read opens one modal; the first can't reopen it", async () => {
		const { container, user } = await setupTracker([source]);
		const cell = cellButton(container, NOW, ROW.squats);
		const first = holdCellRead();
		await pressEdit(user, cell);
		await user.click(await findEdit());

		const dialog = await screen.findByRole("dialog"); // the second click's
		expect(screen.getAllByRole("dialog")).toEqual([dialog]);
		await user.click(button(dialog, "Cancel"));
		await first.release();
		nothingOpen();
	});

	it("#212: the last cell clicked opens; an earlier cell's late result or failure is ignored", async () => {
		const { container, user } = await setupTracker([source, [NOW, STRETCH.id, { notes: "other" }]]);
		for (const deliver of ["release", "fail"]) {
			const first = holdCellRead();
			await pressEdit(user, cellButton(container, NOW, ROW.squats));
			const dialog = await openCell(user, container, NOW, ROW.stretch);
			await first[deliver]("Too late");

			expect(screen.getAllByRole("dialog")).toEqual([dialog]);
			expect(notesOf(dialog)).toHaveValue("other");
			expect(screen.queryByText("Too late")).toBeNull();
			await user.click(button(dialog, "Cancel"));
			nothingOpen();
		}
	});

	it("#212: a click between a result and its render can't move the draft to another cell", async () => {
		const other = [NOW, STRETCH.id, { notes: "other" }];
		const { container, user, seeded } = await setupTracker([source, other]);
		const read = holdCellRead();
		await pressEdit(user, cellButton(container, NOW, ROW.squats));
		await clickBeforeRender(read, cellButton(container, NOW, ROW.stretch));

		const dialog = screen.getByRole("dialog");
		expect(within(dialog).getByText("squats")).toBeVisible();
		expect(notesOf(dialog)).toHaveValue("source");
		await user.click(button(dialog, "Save"));
		await waitFor(nothingOpen);
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
		expect(await stored(NOW, STRETCH.id)).toEqual(seeded[1]);
	});

	it("#212: a result that arrives after leaving the Tracker is ignored", async () => {
		await seedTracker();
		await seedEntry(...source);
		const Leavable = () => {
			const [left, setLeft] = useState(false);
			return left ? <p>Another page</p> : <Page onLeave={() => setLeft(true)} />;
		};
		const Page = ({ onLeave }) => (
			<>
				<button onClick={onLeave}>Leave</button>
				<Tracker />
			</>
		);
		const { container } = await renderAt(Leavable, { url: "/" });
		await screen.findByText("squats");
		const user = userEvent.setup({ delay: null });

		const read = holdCellRead();
		await pressEdit(user, cellButton(container, NOW, ROW.squats));
		await user.click(screen.getByRole("button", { name: "Leave" }));
		expect(screen.getByText("Another page")).toBeVisible();
		await read.release();
		nothingOpen();
	});

	it("M-17: Undo isn't offered while its cell is being opened, and returns if the read fails", async () => {
		const { container, user, seeded } = await setupTracker([source]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(dialog, "Delete"));
		await screen.findByRole("button", { name: "Undo" });
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeUndefined());

		const read = holdCellRead();
		await pressEdit(user, cellButton(container, NOW, ROW.squats));
		nothingOpen();
		expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
		await read.fail("The database is gone");
		await user.click(screen.getByRole("button", { name: "Undo" }));
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]));
	});
});

describe("Picking Duplicate's destination", () => {
	it("D-3: an occupied destination outside the loaded range asks to confirm", async () => {
		const { container, user, seeded } = await setupTracker([source, far]);
		await startDuplicate(user, container);
		await user.click(scrollAhead(container, ROW.squats));

		const ask = await screen.findByRole("alertdialog");
		expect(screen.queryByRole("dialog")).toBeNull();
		await user.click(button(ask, "Cancel"));
		nothingOpen();
		expect(await stored(AHEAD, SQUATS.id)).toEqual(seeded[1]);
	});

	it("D-3: no copy opens while the destination is read, so none can replace it unconfirmed", async () => {
		const { container, user } = await setupTracker([source, far]);
		await startDuplicate(user, container);
		const cell = scrollAhead(container, ROW.squats);
		const read = holdCellRead();
		await user.click(cell);
		nothingOpen();
		expect(screen.getByText(BANNER)).toBeVisible();

		await read.release();
		expect(screen.getByRole("alertdialog")).toBeVisible();
		expect(screen.queryByRole("dialog")).toBeNull();
		await user.click(button(screen.getByRole("alertdialog"), "Continue"));
		const dialog = screen.getByRole("dialog");
		expect(heading(dialog)).toHaveTextContent("Edit entry");
		expect(notesOf(dialog)).toHaveValue("source");
	});

	it("#212: a failed read shows the alert, keeps the pick mode and writes nothing", async () => {
		const { container, user } = await setupTracker([source, far]);
		await startDuplicate(user, container);
		const cell = scrollAhead(container, ROW.squats);
		const before = await entryRecords();
		const read = holdCellRead();
		await user.click(cell);
		await read.fail("The database is gone");

		expect(screen.getByText("The database is gone")).toBeVisible();
		nothingOpen();
		expect(screen.getByText(BANNER)).toBeVisible();
		expect(await entryRecords()).toEqual(before);
		// The pick goes on: the same cell again is read again
		await user.click(cell);
		expect(await screen.findByRole("alertdialog")).toBeVisible();
	});

	it("D-1: a destination's late result or failure is ignored after Cancel and after Escape", async () => {
		const { container, user } = await setupTracker([source, squats(PAST, "destination")]);
		const cancels = [
			() => user.click(button(screen.getByRole("status"), "Cancel")),
			() => user.keyboard("{Escape}"),
		];
		for (const cancel of cancels)
			for (const deliver of ["release", "fail"]) {
				await startDuplicate(user, container);
				const read = holdCellRead();
				await user.click(cellButton(container, PAST, ROW.squats));
				await cancel();
				await read[deliver]("Too late");

				// The source's modal is back, and stays
				const dialog = screen.getByRole("dialog");
				expect(notesOf(dialog)).toHaveValue("source");
				expect(screen.queryByRole("alertdialog")).toBeNull();
				expect(screen.queryByText("Too late")).toBeNull();
				await user.click(button(dialog, "Cancel"));
				nothingOpen();
			}
	});

	it("D-3: a click between a result and its render can't skip the confirmation", async () => {
		const { container, user } = await setupTracker([source, squats(PAST, "destination")]);
		await startDuplicate(user, container);
		const read = holdCellRead();
		await user.click(cellButton(container, PAST, ROW.stretch)); // empty: its result opens the copy
		await clickBeforeRender(read, cellButton(container, PAST, ROW.squats)); // occupied

		const dialog = screen.getByRole("dialog");
		expect(within(dialog).getByText("stretch")).toBeVisible();
		await user.click(button(dialog, "Save"));
		await waitFor(nothingOpen);
		await waitFor(async () => expect((await stored(PAST, STRETCH.id))?.notes).toBe("source"));
		expect((await stored(PAST, SQUATS.id)).notes).toBe("destination");
	});

	it("D-3: a click between a result and its render leaves the confirmation on its cell", async () => {
		const { container, user } = await setupTracker([source, squats(PAST, "destination")]);
		await startDuplicate(user, container);
		const read = holdCellRead();
		await user.click(cellButton(container, PAST, ROW.squats)); // occupied: its result asks
		await clickBeforeRender(read, cellButton(container, PAST, ROW.stretch)); // empty

		expect(screen.getByRole("alertdialog")).toHaveTextContent("squats");
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("#212: the last destination clicked counts; an earlier one's late result is ignored", async () => {
		const { container, user } = await setupTracker([source, squats(PAST, "destination")]);
		await startDuplicate(user, container);
		const first = holdCellRead();
		await user.click(cellButton(container, PAST, ROW.squats)); // occupied
		await user.click(cellButton(container, PAST, ROW.stretch)); // empty

		const dialog = await screen.findByRole("dialog");
		await first.release();
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(screen.getAllByRole("dialog")).toEqual([dialog]);
		expect(within(dialog).getByText("stretch")).toBeVisible();
	});
});
