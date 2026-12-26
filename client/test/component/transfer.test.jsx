// Duplicate and Move from the quick bar, which write without the modal (spec: tracker.md, D-7, D-8, Q-12, T-10).
import { saveAppearance } from "@/data/appearance.ts";
import { db } from "@/data/db.ts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Tracker from "@/containers/tracker";

import {
	FUTURE,
	MEDIUM_LEVEL,
	NOW,
	PAST,
	PLAIN,
	ROW,
	SQUATS,
	STRETCH,
	YOGA,
	cellButton,
	clearCell,
	entryRecords,
	fixToday,
	line,
	openCell,
	seedEntry,
	seedTracker,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";
import { renderAt } from "./render.jsx";
import { failWrites, holdWrites } from "./writes.js";

fixToday();
beforeEach(() => saveAppearance({ cellHeight: 3 }));

const VALUES = { "m-sets": 3, "m-reps": 10, "m-kg": 20 };
const LOG = line(VALUES);
const PLAN = line(VALUES, false);
const DATA = { details: [LOG, PLAN], level: MEDIUM_LEVEL, notes: "Heavy day" };
const SOURCE = [NOW, SQUATS.id, DATA];
const KINDS = [
	["Duplicate", "Pick a day to copy to"],
	["Move", "Pick a day to move to"],
];

const bar = () => screen.queryByRole("region", { name: /^Quick actions: / });
const action = (name) => within(bar()).getByRole("button", { name });
const undo = () => screen.findByRole("button", { name: "Undo" });
const expectSelected = (cell) =>
	expect([...globalThis.document.querySelectorAll(".pill--selected")]).toEqual(cell ? [cell] : []);

/** Selects today's squats and starts the pick from the bar. */
const start = async (kind, entries = [SOURCE]) => {
	const tracker = await setupTracker(entries);
	const { container, user } = tracker;
	await user.click(cellButton(container, NOW, ROW.squats));
	await settleIo();
	await user.click(action(kind));
	const pick = (offset, row = ROW.squats) => user.click(cellButton(container, offset, row));
	return { ...tracker, pick, source: cellButton(container, NOW, ROW.squats) };
};

const OTHER = { notes: "other" };
/** Deletes stretch's entry, whose toast then offers Undo, and starts the pick from squats. */
const afterDelete = async (kind, extra = null, data = DATA) => {
	const tracker = await setupTracker([
		[NOW, SQUATS.id, data],
		[NOW, STRETCH.id, { notes: "deleted" }],
		...(extra ? [extra] : []),
	]);
	const { container, user } = tracker;
	await clearCell(user, container, NOW, ROW.stretch);
	await undo();
	await user.click(cellButton(container, NOW, ROW.squats));
	await settleIo();
	await user.click(action(kind));
	const pick = (offset, row = ROW.squats) => user.click(cellButton(container, offset, row));
	return { ...tracker, pick };
};

describe("The quick bar's Duplicate and Move", () => {
	it("Q-12: both are disabled on an empty cell", async () => {
		const { container, user } = await setupTracker();
		await user.click(cellButton(container, NOW, ROW.squats));
		await settleIo();
		for (const [kind, banner] of KINDS) {
			expect(action(kind)).toHaveAttribute("aria-disabled", "true");
			await user.click(action(kind));
			expect(screen.queryByText(banner)).toBeNull();
		}
	});

	it.each(KINDS)(
		"D-7, D-8, T-10: %s starts the pick at once, with the focus on the source's cell",
		async (kind, banner) => {
			const { source } = await start(kind);
			expect(screen.getByText(banner)).toBeVisible();
			expect(bar()).toBeNull();
			expectSelected(null);
			expect(source).toHaveFocus();
			expect(screen.queryByRole("dialog")).toBeNull();
		}
	);

	it.each(KINDS)(
		"D-7: Cancel, Escape and the source itself end %s without a change",
		async (kind) => {
			const { user, source, pick } = await start(kind);
			const before = await entryRecords();
			const ways = [
				() => user.click(screen.getByRole("button", { name: "Cancel" })),
				() => user.keyboard("{Escape}"),
				() => pick(NOW),
			];
			for (const [i, leave] of ways.entries()) {
				if (i) await user.click(action(kind));
				await leave();
				expect(screen.queryByText(/^Pick a day/)).toBeNull();
				expectSelected(source);
				expect(source).toHaveFocus();
				await settleIo();
			}
			expect(await entryRecords()).toEqual(before);
		}
	);

	it("D-7: Duplicate writes the copy at once and selects it; Undo empties the cell again", async () => {
		const { container, user, seeded, pick } = await start("Duplicate");
		await pick(PAST);
		expect(
			await screen.findByText("Copied squats, Thu Dec 10 2026 to squats, Wed Dec 09 2026.")
		).toBeVisible();
		expect(await stored(PAST, SQUATS.id)).toEqual({ ...seeded[0], date: "2026-12-09" });
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
		expectSelected(cellButton(container, PAST, ROW.squats));
		expect(screen.queryByRole("dialog")).toBeNull();

		await user.click(await undo());
		await waitFor(async () => expect(await stored(PAST, SQUATS.id)).toBeFalsy());
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
	});

	it("D-8: Move empties the source in the same step, and Undo restores both cells", async () => {
		const { container, user, seeded, pick } = await start("Move");
		await pick(PAST);
		expect(
			await screen.findByText("Moved squats, Thu Dec 10 2026 to squats, Wed Dec 09 2026.")
		).toBeVisible();
		expect(await stored(PAST, SQUATS.id)).toEqual({ ...seeded[0], date: "2026-12-09" });
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
		expectSelected(cellButton(container, PAST, ROW.squats));

		await user.click(await undo());
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]));
		expect(await stored(PAST, SQUATS.id)).toBeFalsy();
	});

	it.each(KINDS)("D-7: Undo of %s selects the source again", async (kind) => {
		const { container, user, pick } = await start(kind);
		await pick(PAST);
		await user.click(await undo());
		await waitFor(() => expectSelected(cellButton(container, NOW, ROW.squats)));
		// The bar shows once it has read the protocol
		await waitFor(() =>
			expect(bar()).toHaveAccessibleName("Quick actions: squats, Thu Dec 10 2026")
		);
	});

	it("D-7: Undo selects no cell when the source's day isn't drawn any more", async () => {
		const { container, pick, user } = await start("Duplicate");
		await pick(PAST);
		const button = await undo();
		// jsdom has no layout and draws every day: without its id, the cell is as good as gone
		cellButton(container, NOW, ROW.squats).removeAttribute("id");
		await user.click(button);
		await waitFor(() => expectSelected(null));
		expect(await stored(PAST, SQUATS.id)).toBeFalsy();
	});

	it("D-7: Undo leaves a cell alone that the user has selected since, and selects none by itself", async () => {
		const { container, user, pick } = await start("Move");
		await pick(PAST);
		await undo();
		await user.click(cellButton(container, NOW, ROW.stretch));
		await user.click(await undo());
		await waitFor(async () => expect(await stored(PAST, SQUATS.id)).toBeFalsy());
		expectSelected(cellButton(container, NOW, ROW.stretch));
	});

	it("D-8: Undo restores neither cell when the source's cell was filled since", async () => {
		const { user, pick } = await start("Move");
		await pick(PAST);
		const button = await undo();
		await seedEntry(NOW, SQUATS.id, { notes: "newer" });
		const before = await entryRecords();
		await user.click(button);
		expect(await screen.findByText(/Undo restored nothing/)).toBeVisible();
		expect(await entryRecords()).toEqual(before);
	});

	it.each(KINDS)("D-4: onto a future day, %s turns logs into plans", async (kind) => {
		const { pick } = await start(kind);
		await pick(FUTURE);
		await undo();
		expect(await stored(FUTURE, SQUATS.id)).toMatchObject({
			details: [PLAN, PLAN],
			level: { ...MEDIUM_LEVEL, done: false },
			notes: "Heavy day",
		});
	});

	it.each(KINDS)("D-4: onto a future day, %s drops a level that nobody rated", async (kind) => {
		const level = { intensity: 0, recovery: 0, done: true };
		const { pick } = await start(kind, [[NOW, SQUATS.id, { details: [PLAN], level }]]);
		await pick(FUTURE);
		await undo();
		expect(await stored(FUTURE, SQUATS.id)).toMatchObject({ details: [PLAN], level: null });
	});

	it.each(KINDS)("D-3, D-7: a filled destination asks before %s replaces it", async (kind) => {
		const { user, seeded, pick } = await start(kind, [
			SOURCE,
			[PAST, SQUATS.id, { notes: "there" }],
		]);
		const before = await entryRecords();
		await pick(PAST);
		let ask = await screen.findByRole("alertdialog", { name: "Replace the entry?" });
		await user.click(within(ask).getByRole("button", { name: "Cancel" }));
		expect(await entryRecords()).toEqual(before);
		expect(screen.getByText(/^Pick a day/)).toBeVisible();

		await pick(PAST);
		ask = await screen.findByRole("alertdialog");
		await user.click(within(ask).getByRole("button", { name: "Replace" }));
		const button = await undo();
		expect(await stored(PAST, SQUATS.id)).toEqual({ ...seeded[0], date: "2026-12-09" });
		await user.click(button);
		await waitFor(async () => expect(await stored(PAST, SQUATS.id)).toEqual(seeded[1]));
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
	});

	it.each(["Cancel", "Replace"])(
		"D-7, M-17: Undo during the question is waited for, and %s works after it",
		async (choice) => {
			const { user, seeded, pick } = await afterDelete("Duplicate", [PAST, SQUATS.id, OTHER]);
			await pick(PAST);
			await screen.findByRole("alertdialog");
			const release = await holdWrites();
			await user.click(await undo());
			for (const name of ["Cancel", "Replace"])
				expect(screen.getByRole("button", { name })).toBeDisabled();
			await release();
			await waitFor(async () => expect(await stored(NOW, STRETCH.id)).toEqual(seeded[1]));
			await waitFor(() => expect(screen.getByRole("button", { name: choice })).toBeEnabled());
			await user.click(screen.getByRole("button", { name: choice }));
			const notes = choice === "Replace" ? "Heavy day" : "other";
			await waitFor(async () => expect((await stored(PAST, SQUATS.id)).notes).toBe(notes));
		}
	);

	it("D-7, M-17: no cell is picked while Undo is written, so a failed Undo keeps its toast", async () => {
		const { user, pick } = await afterDelete("Duplicate");
		const before = await entryRecords();
		const release = await holdWrites();
		const recover = failWrites();
		await user.click(await undo());
		await pick(PAST);
		await release();
		expect(await screen.findByText("disk full")).toBeVisible();
		recover();
		expect(await entryRecords()).toEqual(before);
		expect(screen.getByText("Pick a day to copy to")).toBeVisible();
		await user.click(await undo());
		await waitFor(async () => expect(await stored(NOW, STRETCH.id)).toBeTruthy());
	});

	it("T-22, M-17: a copy that writes nothing doesn't replace a toast with Undo", async () => {
		const { user, seeded, pick } = await afterDelete("Duplicate", null, { details: [LOG] });
		await pick(NOW, ROW.yoga);
		await waitFor(() => expect(screen.queryByText(/^Pick a day/)).toBeNull());
		expect(screen.queryByText(/^Nothing was copied/)).toBeNull();
		await user.click(await undo());
		await waitFor(async () => expect(await stored(NOW, STRETCH.id)).toEqual(seeded[1]));
	});

	it("D-7, M-24, T-10: asks again when the destination changed after the question", async () => {
		const { container, user, pick } = await start("Duplicate", [
			SOURCE,
			[PAST, SQUATS.id, { notes: "there" }],
		]);
		await pick(PAST);
		await screen.findByRole("alertdialog");
		const newer = await seedEntry(PAST, SQUATS.id, { notes: "newer" });
		await user.click(screen.getByRole("button", { name: "Replace" }));
		expect(await screen.findByText(/has changed since you were asked/)).toBeVisible();
		await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus());
		expect(await stored(PAST, SQUATS.id)).toEqual(newer);
		await user.click(screen.getByRole("button", { name: "Cancel" }));
		expect(cellButton(container, PAST, ROW.squats)).toHaveFocus();

		await pick(PAST);
		await screen.findByRole("alertdialog");
		await user.click(screen.getByRole("button", { name: "Replace" }));
		await waitFor(async () => expect((await stored(PAST, SQUATS.id)).notes).toBe("Heavy day"));
	});

	it("D-2, D-6, D-7: Duplicate to another row keeps the matching values and says what it skipped", async () => {
		const { container, pick } = await start("Duplicate");
		await pick(NOW, ROW.plain);
		expect(
			await screen.findByText(
				/^Copied squats, .* to plain, .*\. Skipped sets \(2 values\) and kg \(2 values\), because plain has no matching metric\.$/
			)
		).toBeVisible();
		expect((await stored(NOW, PLAIN.id)).details).toEqual([
			line({ "m-reps": 10 }),
			line({ "m-reps": 10 }, false),
		]);
		expectSelected(cellButton(container, NOW, ROW.plain));
	});

	it.each([
		["yoga", "has no metrics"],
		["stretch", "has only others, and holds an entry"],
	])("D-7, M-22: a copy whose values were all skipped writes nothing: %s %s", async (name) => {
		const { source, pick } = await start("Duplicate", [
			[NOW, SQUATS.id, { details: [LOG] }],
			[NOW, STRETCH.id, { notes: "there" }],
		]);
		const before = await entryRecords();
		await pick(NOW, ROW[name]);
		expect(
			await screen.findByText(`Nothing was copied: ${name} has no metric for these values.`)
		).toBeVisible();
		expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
		expect(await entryRecords()).toEqual(before);
		expectSelected(source);
		expect(source).toHaveFocus();
	});

	it.each(KINDS)(
		"D-4, D-7: %s of only an unrated level to a future day says why not",
		async (kind) => {
			const level = { intensity: 0, recovery: 0, done: true };
			const { pick } = await start(kind, [[NOW, SQUATS.id, { level }]]);
			const before = await entryRecords();
			await pick(FUTURE);
			expect(await screen.findByText(/the entry holds nothing to plan\.$/)).toBeVisible();
			expect(await entryRecords()).toEqual(before);
		}
	);

	it("D-4, M-32: a copy without its lines keeps the level as it showed", async () => {
		const { pick } = await start("Duplicate", [
			[NOW, SQUATS.id, { details: [LOG], level: { ...MEDIUM_LEVEL, done: false } }],
		]);
		await pick(NOW, ROW.yoga);
		await undo();
		expect(await stored(NOW, YOGA.id)).toMatchObject({ details: [], level: MEDIUM_LEVEL });
	});

	it("D-4, M-32: a note takes along the level 0 that only the lines made", async () => {
		const { pick } = await start("Duplicate", [[NOW, SQUATS.id, { details: [LOG], notes: "x" }]]);
		await pick(NOW, ROW.yoga);
		await undo();
		expect((await stored(NOW, YOGA.id)).level).toEqual({ intensity: 0, recovery: 0, done: true });
	});

	it("D-4, M-15: a planned level of only zeros isn't copied to a future day", async () => {
		const level = { intensity: 0, recovery: 0, done: false };
		const { pick } = await start("Duplicate", [[NOW, SQUATS.id, { level, notes: "x" }]]);
		await pick(FUTURE);
		await undo();
		expect(await stored(FUTURE, SQUATS.id)).toMatchObject({ level: null, notes: "x" });
	});

	it("D-7, M-21: values of a removed metric don't make a copy of empty lines", async () => {
		const { pick } = await start("Duplicate", [
			[NOW, SQUATS.id, { details: [line({ "m-gone": 5 })] }],
		]);
		await pick(NOW, ROW.plain);
		expect(await screen.findByText(/^Nothing was copied/)).toBeVisible();
		expect(await stored(NOW, PLAIN.id)).toBeFalsy();
	});

	it("T-22: it does replace a toast whose Undo restored nothing", async () => {
		const { user, pick } = await afterDelete("Duplicate", null, { details: [LOG] });
		await seedEntry(NOW, STRETCH.id, { notes: "newer" });
		await user.click(await undo());
		await screen.findByText(/Undo restored nothing/);
		await pick(NOW, ROW.yoga);
		expect(await screen.findByText(/^Nothing was copied/)).toBeVisible();
	});

	it("D-7: lines without matching values still go along with a level", async () => {
		const { pick } = await start("Duplicate", [
			[NOW, SQUATS.id, { details: [LOG], level: MEDIUM_LEVEL }],
		]);
		await pick(NOW, ROW.stretch);
		await undo();
		expect(await stored(NOW, STRETCH.id)).toMatchObject({ level: MEDIUM_LEVEL });
	});

	it("D-8, M-17: after a move, opening the source's cell ends the toast, and Undo with it", async () => {
		const { container, user, pick } = await start("Move");
		await pick(PAST);
		await undo();
		await openCell(user, container, NOW, ROW.squats);
		expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
	});

	it.each(KINDS)("D-7: %s takes the source as it is by then", async (kind) => {
		const { pick } = await start(kind);
		await seedEntry(NOW, SQUATS.id, { notes: "newer" });
		await pick(PAST);
		await undo();
		expect(await stored(PAST, SQUATS.id)).toMatchObject({ details: [], notes: "newer" });
	});

	it.each([
		["Duplicate", "Nothing was copied: the entry is gone."],
		["Move", "Nothing was moved: the entry is gone."],
	])("D-7: when the source is gone, %s writes nothing and says so", async (kind, text) => {
		const { pick } = await start(kind);
		await db.entries.clear();
		await pick(PAST);
		expect(await screen.findByText(text)).toBeVisible();
		expect(await entryRecords()).toEqual([]);
	});

	it("D-8: while Move picks, the other rows are disabled and a press there does nothing", async () => {
		const { container, pick } = await start("Move");
		const before = await entryRecords();
		for (const [row, isDisabled] of [
			[ROW.stretch, true],
			[ROW.squats, false],
		])
			for (const offset of [PAST, NOW, FUTURE])
				expect(cellButton(container, offset, row).getAttribute("aria-disabled")).toBe(
					isDisabled ? "true" : null
				);
		await pick(PAST, ROW.stretch);
		await settleIo();
		expect(screen.getByText("Pick a day to move to")).toBeVisible();
		expect(await entryRecords()).toEqual(before);
		expect(await stored(PAST, STRETCH.id)).toBeFalsy();
	});

	const preview = (cell) => cell.querySelector(".pill--preview");
	const previewLines = (cell) =>
		[...preview(cell).querySelectorAll("[data-line]")].map((el) => [
			el.dataset.line,
			el.textContent,
		]);

	it.each(KINDS)(
		"D-1, D-4: %s shows the entry in the empty cell under the mouse, as it would be there",
		async (kind) => {
			const { container, user, source } = await start(kind);
			const future = cellButton(container, FUTURE, ROW.squats);
			await user.hover(future);
			expect(future).toHaveClass("pill--aimed");
			await waitFor(() => expect(preview(future)).toBeInTheDocument()); // the source is read
			expect(previewLines(future)).toEqual([
				["plan", "3·10·20"],
				["plan", "3·10·20"],
			]);
			expect(preview(future)).toHaveClass("pill--planned");
			expect(future).toHaveAccessibleName(/, empty, recovering$/);

			const past = cellButton(container, PAST, ROW.squats);
			await user.hover(past);
			expect(preview(future)).toBeNull();
			expect(future).not.toHaveClass("pill--aimed");
			expect(preview(past)).toHaveClass("pill--done");
			expect(previewLines(past)).toEqual([
				["log", "3·10·20"],
				["plan", "3·10·20"],
			]);

			await user.hover(source);
			expect(source).not.toHaveClass("pill--aimed");
			expect(source).not.toHaveClass("pill--picking");
		}
	);

	it("D-1: no preview in a cell with an entry, for a copy that holds nothing, or outside the pick mode", async () => {
		const { container, user } = await start("Duplicate", [
			[NOW, SQUATS.id, { details: [LOG] }],
			[PAST, SQUATS.id, OTHER],
		]);
		const filled = cellButton(container, PAST, ROW.squats);
		await user.hover(filled);
		expect(filled).toHaveClass("pill--aimed");
		expect(preview(filled)).toBeNull();
		const yoga = cellButton(container, NOW, ROW.yoga);
		const plain = cellButton(container, NOW, ROW.plain);
		await user.hover(plain);
		await waitFor(() => expect(preview(plain)).toBeInTheDocument()); // the source is read
		await user.hover(yoga);
		expect(yoga).toHaveClass("pill--aimed");
		expect(preview(yoga)).toBeNull();

		await user.keyboard("{Escape}");
		await user.hover(cellButton(container, FUTURE, ROW.squats));
		expect(container.querySelector(".pill--aimed, .pill--preview")).toBeNull();
	});

	it("D-1: the ring follows when the grid scrolls under a still mouse, and is on one cell only", async () => {
		const { container } = await start("Duplicate");
		const [past, future, plain] = [
			cellButton(container, PAST, ROW.squats),
			cellButton(container, FUTURE, ROW.squats),
			cellButton(container, FUTURE, ROW.plain),
		];
		const aimed = () => [...container.querySelectorAll(".pill--aimed")];
		// No pointermove, as while scrolling
		fireEvent.pointerEnter(past, { pointerType: "mouse" });
		expect(aimed()).toEqual([past]);
		fireEvent.pointerLeave(past, { pointerType: "mouse" });
		fireEvent.pointerEnter(future, { pointerType: "mouse" });
		expect(aimed()).toEqual([future]);

		// The keyboard takes it, and a still mouse doesn't take it back, but one that moves does
		const matches = vi
			.spyOn(plain, "matches")
			.mockImplementation((selector) => selector === ":focus-visible");
		fireEvent.focus(plain);
		matches.mockRestore();
		expect(aimed()).toEqual([plain]);
		await waitFor(() => expect(preview(plain)).toBeInTheDocument());
		fireEvent.pointerEnter(past, { pointerType: "mouse" });
		expect(aimed()).toEqual([plain]);
		fireEvent.pointerMove(past, { pointerType: "mouse" });
		expect(aimed()).toEqual([past]);

		// A finger doesn't aim
		fireEvent.pointerLeave(past, { pointerType: "mouse" });
		fireEvent.pointerEnter(future, { pointerType: "touch" });
		fireEvent.pointerMove(future, { pointerType: "touch" });
		expect(aimed()).toEqual([]);
	});

	it("D-8: while Move picks, a cell of another row doesn't answer the mouse", async () => {
		const { container, user } = await start("Move");
		const other = cellButton(container, PAST, ROW.stretch);
		await user.hover(other);
		expect(other).not.toHaveClass("pill--aimed");
		expect(preview(other)).toBeNull();
	});

	it("D-7: Duplicate disables no row", async () => {
		const { container } = await start("Duplicate");
		expect(container.querySelector(".pill[aria-disabled]")).toBeNull();
	});

	it("ADR 0034: a double click writes once, and the pick waits for its write", async () => {
		const { user, pick } = await start("Duplicate");
		const release = await holdWrites();
		await pick(PAST);
		await pick(FUTURE);
		await pick(NOW); // the source
		await user.keyboard("{Escape}");
		expect(screen.getByText("Pick a day to copy to")).toBeVisible();
		expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
		await release();
		await undo();
		expect(await stored(PAST, SQUATS.id)).toBeTruthy();
		expect(await stored(FUTURE, SQUATS.id)).toBeFalsy();
	});

	it("D-8, M-17: a move that ends after the user left the Tracker is done, and can be undone", async () => {
		await seedTracker();
		const seeded = await seedEntry(...SOURCE);
		const Page = () => {
			const [isOpen, setIsOpen] = useState(true);
			return (
				<>
					<button onClick={() => setIsOpen(false)}>Leave</button>
					{isOpen && <Tracker />}
				</>
			);
		};
		const { container } = await renderAt(Page, { url: "/" });
		await screen.findByText("squats");
		await settleIo();
		const user = userEvent.setup({ delay: null });
		await user.click(cellButton(container, NOW, ROW.squats));
		await settleIo();
		await user.click(action("Move"));
		const release = await holdWrites();
		await user.click(cellButton(container, PAST, ROW.squats));
		await user.click(screen.getByRole("button", { name: "Leave" }));
		await release();
		const button = await undo();
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
		await user.click(button);
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toEqual(seeded));
		expect(await stored(PAST, SQUATS.id)).toBeFalsy();
	});

	it("ADR 0034: a failed move shows the alert, changes neither cell and keeps the pick", async () => {
		const { seeded, pick } = await start("Move");
		const put = db.entries.put.bind(db.entries);
		vi.spyOn(db.entries, "put")
			.mockImplementationOnce(put)
			.mockRejectedValueOnce(new Error("The disk is full"));
		await pick(PAST);
		expect(await screen.findByText("The disk is full")).toBeVisible();
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
		expect(await stored(PAST, SQUATS.id)).toBeFalsy();
		expect(screen.getByText("Pick a day to move to")).toBeVisible();
	});

	it("T-15: a long press picks like any press", async () => {
		const { container } = await start("Duplicate");
		vi.useFakeTimers();
		const cell = cellButton(container, PAST, ROW.squats);
		fireEvent.pointerDown(cell, { isPrimary: true, button: 0, pointerType: "touch" });
		vi.advanceTimersByTime(600);
		vi.useRealTimers();
		fireEvent.pointerUp(cell, { isPrimary: true });
		fireEvent.click(cell, { detail: 1 });
		await undo();
		expect(await stored(PAST, SQUATS.id)).toBeTruthy();
	});
});
