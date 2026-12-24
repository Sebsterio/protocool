// Duplicate (spec: tracker.md, D-1 to D-6): the pick mode, the confirmation and the copy. Written before the code (#160);
// #162 built it.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GUARD_MS } from "@/containers/entry-modal/components";

import { saveEntry } from "../unit/support/entries.ts";

import {
	FUTURE,
	MEDIUM_LEVEL,
	NOW,
	PAST,
	PLAIN,
	ROW,
	SQUATS,
	YOGA,
	box,
	cellButton,
	entryOf,
	entryRecords,
	fixToday,
	holdCellRead,
	line,
	lineItems,
	lvl,
	num,
	openCell,
	scrollAhead,
	seedEntry,
	seedTracker,
	settleIo,
	setupTracker,
	stored,
	target,
} from "./entry-support.js";
import { getPath, renderShell } from "./render.jsx";
import { countEntryWrites, failWrites, holdWrites } from "./writes.js";

fixToday();
afterEach(() => vi.restoreAllMocks());

const log = line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 });
const plan = line({ "m-sets": 4, "m-reps": 8, "m-kg": 25 }, false);
// The source: today's squats, a log and a plan, a done level and notes
const source = [NOW, SQUATS.id, { details: [log, plan], level: MEDIUM_LEVEL, notes: "Heavy day" }];

const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const button = (scope, name) => within(scope).getByRole("button", { name });
const startDuplicate = async (user, container) => {
	const dialog = await openCell(user, container, NOW, ROW.squats);
	await user.click(button(dialog, "Duplicate"));
	await closed();
};
const pick = async (user, container, offset) => {
	await user.click(cellButton(container, offset, ROW.squats));
};
const notesOf = (dialog) => within(dialog).getByRole("textbox", { name: "Notes" });

describe("Duplicate", () => {
	it("D-1: Duplicate shows a banner; Cancel restores the modal", async () => {
		const { container, user } = await setupTracker([source]);
		await startDuplicate(user, container);

		const banner = await screen.findByRole("status");
		expect(banner).toHaveTextContent("Pick a day to copy to");
		expect(screen.queryByRole("dialog")).toBeNull();
		await user.click(button(banner, "Cancel"));

		const dialog = await screen.findByRole("dialog");
		expect(notesOf(dialog)).toHaveValue("Heavy day");
		expect(screen.queryByRole("status")).toBeNull();
		await user.click(button(dialog, "Cancel"));
		expect(cellButton(container, NOW, ROW.squats)).toHaveFocus();
	});

	it("D-1: Escape cancels the pick mode, and the source's modal returns", async () => {
		const { container, user } = await setupTracker([source]);
		await startDuplicate(user, container);
		await screen.findByText("Pick a day to copy to");
		cellButton(container, PAST, ROW.squats).focus();
		await user.keyboard("{Escape}");
		const dialog = await screen.findByRole("dialog");
		expect(notesOf(dialog)).toHaveValue("Heavy day");
		expect(screen.queryByText("Pick a day to copy to")).toBeNull();
		await user.keyboard("{Escape}");
		expect(cellButton(container, NOW, ROW.squats)).toHaveFocus();
	});

	it("T-11, D-1: Escape in the sync status panel closes only the panel", async () => {
		const { container, user } = await setupTracker([source]);
		await startDuplicate(user, container);
		const syncStatus = screen.getByRole("button", { name: /^Sync status/ });
		await user.click(syncStatus);
		await user.keyboard("{Escape}");
		expect(syncStatus).toHaveAttribute("aria-expanded", "false");
		expect(screen.getByText("Pick a day to copy to")).toBeVisible();
	});

	it("T-10: Continue then Cancel returns to the destination", async () => {
		const { container, user } = await setupTracker([source, [PAST, SQUATS.id, { notes: "old" }]]);
		await startDuplicate(user, container);
		await pick(user, container, PAST);
		await user.click(button(await screen.findByRole("alertdialog"), "Continue"));
		await user.click(button(await screen.findByRole("dialog"), "Cancel"));
		expect(cellButton(container, PAST, ROW.squats)).toHaveFocus();
	});

	it.each(["before", "after"])(
		"T-10: focus returns to the table if the source leaves %s reopening",
		async (when) => {
			const { container, user } = await setupTracker([source]);
			const table = screen.getByRole("region", { name: "Tracker table" });
			await startDuplicate(user, container);
			if (when === "before") scrollAhead(container, ROW.squats);
			await user.click(button(await screen.findByRole("status"), "Cancel"));
			const dialog = await screen.findByRole("dialog");
			if (when === "after") scrollAhead(container, ROW.squats);
			await user.click(button(dialog, "Cancel"));
			expect(table).toHaveFocus();
		}
	);

	it("T-5, D-1: row headers do nothing in pick mode, nor while the confirmation is open", async () => {
		const { container, user } = await setupTracker([source, [PAST, SQUATS.id, { notes: "old" }]]);
		await startDuplicate(user, container);
		await screen.findByText("Pick a day to copy to");
		const header = screen.getByRole("button", { name: "Edit stretch" });
		expect(header).toHaveAttribute("aria-disabled", "true");
		await user.click(header);
		expect(header).toHaveFocus();
		await user.keyboard("{Enter} ");
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.getByText("Pick a day to copy to")).toBeVisible();

		await pick(user, container, PAST);
		const ask = await screen.findByRole("alertdialog");
		await user.click(screen.getByText("stretch"));
		expect(screen.queryByRole("dialog")).toBeNull();

		// The Duplicate is still under way, and afterwards the headers work again
		await user.click(button(ask, "Cancel"));
		await user.click(button(await screen.findByRole("status"), "Cancel"));
		await user.click(button(await screen.findByRole("dialog"), "Cancel"));
		await user.click(screen.getByText("stretch"));
		expect(await screen.findByRole("heading", { name: "Edit Target" })).toBeVisible();
	});

	it("D-1: the next cell clicked is the destination", async () => {
		const { container, user } = await setupTracker([source]);
		await startDuplicate(user, container);
		await screen.findByText("Pick a day to copy to");
		await pick(user, container, PAST);

		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByText("squats")).toBeVisible();
		expect(dialog.textContent).toMatch(/\b0?9\b/); // yesterday, the 9th
		expect(screen.queryByText("Pick a day to copy to")).toBeNull();
	});

	it("D-2: the modal reopens on the destination prefilled", async () => {
		const { container, user } = await setupTracker([source]);
		await startDuplicate(user, container);
		await pick(user, container, PAST);

		const dialog = await screen.findByRole("dialog");
		expect(notesOf(dialog)).toHaveValue("Heavy day");
		const [first, second] = lineItems(dialog);
		expect(lineItems(dialog)).toHaveLength(2);
		expect(within(first).getByRole("spinbutton", { name: "sets" })).toHaveValue(3);
		expect(within(first).getByRole("checkbox", { name: "Done" })).toBeChecked();
		expect(within(second).getByRole("spinbutton", { name: "sets" })).toHaveValue(4);
		expect(within(second).getByRole("checkbox", { name: "Done" })).not.toBeChecked();
		const medium = within(within(dialog).getByRole("group", { name: "Level" })).getByRole(
			"button",
			{ name: /^Medium/ }
		);
		expect(medium).toHaveAttribute("aria-pressed", "true");
	});

	it("D-2: nothing is written until Save; Cancel leaves it as it was", async () => {
		const { container, user } = await setupTracker([source]);
		await startDuplicate(user, container);
		await pick(user, container, PAST);

		const dialog = await screen.findByRole("dialog");
		await settleIo();
		expect(await stored(PAST, SQUATS.id)).toBeFalsy();
		await user.click(button(dialog, "Cancel"));
		await closed();
		await settleIo();
		expect(await stored(PAST, SQUATS.id)).toBeFalsy();
		expect(await entryRecords()).toHaveLength(1);
	});

	it("D-2: Save writes the copy to the destination, and the source stays", async () => {
		const { container, user, seeded } = await setupTracker([source]);
		await startDuplicate(user, container);
		await pick(user, container, PAST);
		const dialog = await screen.findByRole("dialog");
		await user.click(button(dialog, "Save"));
		await closed();

		await waitFor(async () =>
			expect(await stored(PAST, SQUATS.id)).toEqual(
				entryOf(PAST, SQUATS.id, { details: [log, plan], level: MEDIUM_LEVEL, notes: "Heavy day" })
			)
		);
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
	});

	it("D-3: an occupied destination asks to confirm; Save replaces it", async () => {
		const old = line({ "m-sets": 9, "m-reps": 9, "m-kg": 9 });
		const { container, user } = await setupTracker([
			source,
			[PAST, SQUATS.id, { details: [old], notes: "old entry" }],
		]);
		await startDuplicate(user, container);
		await pick(user, container, PAST);

		const ask = await screen.findByRole("alertdialog");
		expect(screen.queryByRole("dialog")).toBeNull();
		await settleIo();
		expect((await stored(PAST, SQUATS.id)).notes).toBe("old entry"); // nothing written yet
		await user.click(button(ask, "Continue"));

		const dialog = await screen.findByRole("dialog");
		expect(notesOf(dialog)).toHaveValue("Heavy day");
		expect(lineItems(dialog)).toHaveLength(2);
		await settleIo();
		expect((await stored(PAST, SQUATS.id)).notes).toBe("old entry"); // still not written
		await user.click(button(dialog, "Save"));
		await closed();

		await waitFor(async () =>
			expect(await stored(PAST, SQUATS.id)).toEqual(
				entryOf(PAST, SQUATS.id, {
					details: [log, plan],
					level: MEDIUM_LEVEL,
					notes: "Heavy day",
				})
			)
		);
	});

	it("D-3: Cancel in the confirmation leaves the destination as it was", async () => {
		const old = line({ "m-sets": 9, "m-reps": 9, "m-kg": 9 });
		const { container, user, seeded } = await setupTracker([
			source,
			[PAST, SQUATS.id, { details: [old], notes: "old entry" }],
		]);
		await startDuplicate(user, container);
		await pick(user, container, PAST);

		const ask = await screen.findByRole("alertdialog");
		await user.click(button(ask, "Cancel"));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await settleIo();
		expect(await stored(PAST, SQUATS.id)).toEqual(seeded[1]);
	});

	it("D-4: the copy keeps every state, on a past day too", async () => {
		const planned = { ...MEDIUM_LEVEL, done: false };
		const { container, user } = await setupTracker([
			[NOW, SQUATS.id, { details: [log, plan], level: planned }],
		]);
		await startDuplicate(user, container);
		await pick(user, container, PAST);
		const dialog = await screen.findByRole("dialog");
		await user.click(button(dialog, "Save"));
		await closed();

		await waitFor(async () => {
			const copy = await stored(PAST, SQUATS.id);
			expect(copy.details.map((l) => l.done)).toEqual([true, false]);
			expect(copy.level).toEqual(planned);
		});
	});

	it("D-4: on a future day, logs become plans and done becomes planned", async () => {
		const { container, user } = await setupTracker([source]);
		await startDuplicate(user, container);
		await pick(user, container, FUTURE);
		const dialog = await screen.findByRole("dialog");
		for (const item of lineItems(dialog))
			expect(within(item).getByRole("checkbox", { name: "Done" })).not.toBeChecked();
		await user.click(button(dialog, "Save"));
		await closed();

		await waitFor(async () => {
			const copy = await stored(FUTURE, SQUATS.id);
			expect(copy.details).toEqual([{ ...log, done: false }, plan]);
			expect(copy.level).toEqual({ ...MEDIUM_LEVEL, done: false });
			expect(copy.notes).toBe("Heavy day");
		});
	});

	it("D-5: Duplicate first saves the source's unsaved edits", async () => {
		const { container, user } = await setupTracker([source]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const notes = notesOf(dialog);
		await user.clear(notes);
		await user.type(notes, "Edited, not saved");
		await user.click(button(dialog, "Custom"));
		await user.type(within(dialog).getByRole("spinbutton", { name: "Intensity" }), "{Backspace}7");
		await user.click(button(dialog, "Duplicate"));
		await closed();

		await waitFor(async () =>
			expect(await stored(NOW, SQUATS.id)).toMatchObject({
				notes: "Edited, not saved",
				level: { intensity: 7 },
			})
		);
		await pick(user, container, PAST);
		const copyDialog = await screen.findByRole("dialog");
		expect(notesOf(copyDialog)).toHaveValue("Edited, not saved");
		expect(within(copyDialog).getByRole("spinbutton", { name: "Intensity" })).toHaveValue(7);
	});
});

// Another row: "sets" is missing there, "reps" is spelled in capitals, "kg" is a checkbox, and "Medium" is another level
const PRESS = target("00000000-0000-4000-8000-000000000007", "press", {
	levels: [lvl("p-med", "Medium", 2, 1)],
	metrics: [box("p-kg", "kg"), num("p-reps", "REPS", 5)],
});
const ROWS = [SQUATS, PRESS, PLAIN, YOGA];
const PRESS_LINES = [line({ "p-reps": 10 }), line({ "p-reps": 8 }, false)];
const SKIPPED = "skipped sets (2 values) and kg (2 values), because press has no matching metric.";

describe("Duplicate to another row", () => {
	const toast = () => screen.queryByRole("status");
	const noToast = () => waitFor(() => expect(toast()).toBeNull());
	/** Duplicates today's entry of `from` and picks the cell of `to`; `entries` are seeded besides the source. */
	const copyTo = async (to, offset, { entries = [], from = source } = {}) => {
		const setup = await setupTracker([from, ...entries], ROWS);
		const { container, user } = setup;
		const rowOf = (id) => ROWS.findIndex((t) => t.id === id);
		const dialog = await openCell(user, container, NOW, rowOf(from[1]));
		await user.click(button(dialog, "Duplicate"));
		await screen.findByText("Pick a day to copy to");
		await user.click(cellButton(container, offset, rowOf(to.id)));
		if (entries.length)
			await user.click(button(await screen.findByRole("alertdialog"), "Continue"));
		return { ...setup, dialog: await screen.findByRole("dialog") };
	};
	const save = async (user, dialog) => {
		await user.click(button(dialog, "Save"));
		await closed();
	};

	it("D-1, D-2: each value goes to the metric with the same label and type, and the rest is skipped", async () => {
		const { dialog, user, seeded } = await copyTo(PRESS, PAST);
		expect(within(dialog).getByText("press")).toBeVisible();
		expect(notesOf(dialog)).toHaveValue("Heavy day");
		const lines = lineItems(dialog).map((item) => within(item));
		expect(lines.map((l) => l.getByRole("spinbutton", { name: "REPS" }).value)).toEqual([
			"10",
			"8",
		]);
		expect(lines.map((l) => l.getByRole("checkbox", { name: "kg" }).checked)).toEqual([
			false,
			false,
		]);
		expect(lines.map((l) => l.getByRole("checkbox", { name: "Done" }).checked)).toEqual([
			true,
			false,
		]);

		await save(user, dialog);
		expect(await stored(PAST, PRESS.id)).toEqual(
			entryOf(PAST, PRESS.id, { details: PRESS_LINES, level: MEDIUM_LEVEL, notes: "Heavy day" })
		);
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
	});

	it("D-2, M-21: the level opens as Custom there, and Save keeps it as recorded", async () => {
		const { dialog, user } = await copyTo(PRESS, PAST);
		expect(within(dialog).getByRole("spinbutton", { name: "Intensity" })).toHaveValue(2);
		expect(within(dialog).getByRole("spinbutton", { name: "Recovery" })).toHaveValue(1);
		await save(user, dialog);
		expect((await stored(PAST, PRESS.id)).level).toEqual(MEDIUM_LEVEL);
	});

	it("D-2, D-4: on a future day, the copied log and level become planned", async () => {
		const { dialog, user } = await copyTo(PRESS, FUTURE);
		await save(user, dialog);
		expect(await stored(FUTURE, PRESS.id)).toMatchObject({
			details: PRESS_LINES.map((l) => ({ ...l, done: false })),
			level: { ...MEDIUM_LEVEL, done: false },
		});
	});

	it("D-2, D-6: Cancel writes nothing and shows no toast", async () => {
		const old = { notes: "old" };
		const { dialog, user } = await copyTo(PRESS, PAST, { entries: [[PAST, PRESS.id, old]] });
		const writes = countEntryWrites();
		await user.click(button(dialog, "Cancel"));
		await closed();
		expect(toast()).toBeNull();
		expect(writes).toHaveLength(0);
		expect(await stored(PAST, PRESS.id)).toEqual(entryOf(PAST, PRESS.id, old));
	});

	it("D-6: a copy that skipped nothing shows no toast", async () => {
		const from = [NOW, PLAIN.id, { details: [line({ "m-reps": 12 })] }];
		const { dialog, user } = await copyTo(SQUATS, PAST, { from });
		await save(user, dialog);
		expect((await stored(PAST, SQUATS.id)).details).toEqual([line({ "m-reps": 12 })]);
		expect(toast()).toBeNull();
	});

	it("D-6: Save shows what was skipped, and Undo empties a cell that was empty", async () => {
		const { dialog, user } = await copyTo(PRESS, PAST);
		expect(toast()).toBeNull();
		await save(user, dialog);
		expect(toast()).toHaveTextContent(`Copy to press, Wed Dec 09 2026: ${SKIPPED}`);
		await user.click(button(toast(), "Undo"));
		await noToast();
		expect(await stored(PAST, PRESS.id)).toBeUndefined();
	});

	it("D-6: Undo puts back the entry that the copy replaced", async () => {
		const old = { details: [line({ "p-reps": 3, "p-kg": true })], notes: "old" };
		const { dialog, user } = await copyTo(PRESS, PAST, { entries: [[PAST, PRESS.id, old]] });
		await save(user, dialog);
		expect((await stored(PAST, PRESS.id)).notes).toBe("Heavy day");
		await user.click(button(toast(), "Undo"));
		await noToast();
		expect(await stored(PAST, PRESS.id)).toEqual(entryOf(PAST, PRESS.id, old));
	});

	it("D-6: Dismiss closes the toast, and the copy stays", async () => {
		const { dialog, user } = await copyTo(PRESS, PAST);
		await save(user, dialog);
		await user.click(button(toast(), "Dismiss"));
		expect(toast()).toBeNull();
		expect((await stored(PAST, PRESS.id)).notes).toBe("Heavy day");
	});

	it("D-6, M-14: Clear level saves the copy, so it shows the toast too", async () => {
		const { dialog, user } = await copyTo(PRESS, PAST);
		await user.click(button(dialog, "Discard custom level"));
		vi.spyOn(performance, "now").mockReturnValue(performance.now() + GUARD_MS);
		await user.click(button(dialog, "Clear level"));
		await closed();
		expect(toast()).toHaveTextContent(SKIPPED);
	});

	it.each([
		["changed", { notes: "theirs" }],
		["deleted", null],
	])(
		"D-6: Undo writes nothing when the destination was %s since, and says so",
		async (_, theirs) => {
			const { dialog, user } = await copyTo(PRESS, PAST);
			await save(user, dialog);
			const now = theirs && entryOf(PAST, PRESS.id, theirs);
			await saveEntry(entryOf(PAST, PRESS.id).date, PRESS.id, now);
			const writes = countEntryWrites();
			await user.click(button(toast(), "Undo"));
			await waitFor(() => expect(toast()).toHaveTextContent("Undo restored nothing"));
			expect(within(toast()).queryByRole("button", { name: "Undo" })).toBeNull();
			expect(writes).toHaveLength(0);
			expect((await stored(PAST, PRESS.id)) ?? null).toEqual(now);
		}
	);

	it("D-1, D-6: a copy saved through Duplicate: the pick can't be cancelled during the toast's Undo, so a failure keeps it", async () => {
		const old = { notes: "old" };
		const { dialog, user } = await copyTo(PRESS, PAST, { entries: [[PAST, PRESS.id, old]] });
		await user.click(button(dialog, "Duplicate"));
		await closed();
		// Two bars now: the pick mode's banner and the toast
		const bar = (text) => screen.getAllByRole("status").find((el) => el.textContent.includes(text));
		const banner = () => bar("Pick a day to copy to");
		const undo = () => button(bar(SKIPPED), "Undo");
		expect((await stored(PAST, PRESS.id)).notes).toBe("Heavy day");

		const release = await holdWrites();
		const recover = failWrites();
		await user.click(undo());
		expect(button(banner(), "Cancel")).toBeDisabled();
		await user.keyboard("{Escape}");
		await user.click(button(banner(), "Cancel"));
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(banner()).toBeVisible();

		await release();
		expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
		await waitFor(() => expect(undo()).toBeEnabled());
		expect(button(banner(), "Cancel")).toBeEnabled();

		recover();
		await user.click(undo());
		await waitFor(() => expect(bar(SKIPPED)).toBeUndefined());
		expect(await stored(PAST, PRESS.id)).toEqual(entryOf(PAST, PRESS.id, old));
		await user.keyboard("{Escape}");
		expect(await screen.findByRole("dialog")).toBeVisible();
	});

	describe("#250: the toast's Undo during the pick mode", () => {
		const banner = () => screen.queryByText("Pick a day to copy to");
		const undo = async (user) => {
			await user.click(screen.getByRole("button", { name: "Undo" }));
			await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
		};
		const OLD = { notes: "old" };

		// Duplicate is disabled for an empty cell (M-18), so the source always held an entry before
		it("D-1, D-6: the source's modal returns with the entry that Undo restored, and saves without a warning", async () => {
			const { dialog, user } = await copyTo(PRESS, PAST, { entries: [[PAST, PRESS.id, OLD]] });
			await user.click(button(dialog, "Duplicate"));
			await closed();
			await undo(user);
			await user.keyboard("{Escape}");

			const source = await screen.findByRole("dialog");
			expect(notesOf(source)).toHaveValue("old");
			await user.type(notesOf(source), " and more");
			await save(user, source);
			expect(screen.queryByRole("alertdialog")).toBeNull();
			expect((await stored(PAST, PRESS.id)).notes).toBe("old and more");
		});

		/** A copy on the press row, saved; then today's squats again, with that copy's cell picked as the destination. */
		const pickCopied = async (entries) => {
			const setup = await copyTo(PRESS, PAST, { entries });
			const { container, dialog, user } = setup;
			await save(user, dialog);
			await user.click(button(await openCell(user, container, NOW, 0), "Duplicate"));
			await closed();
			await user.click(cellButton(container, PAST, ROWS.indexOf(PRESS)));
			await screen.findByRole("alertdialog");
			return setup;
		};

		it("D-3, D-6: Continue replaces the entry that Undo restored without another warning", async () => {
			const { user } = await pickCopied([[PAST, PRESS.id, OLD]]);
			await undo(user);
			expect((await stored(PAST, PRESS.id)).notes).toBe("old");
			await user.click(button(screen.getByRole("alertdialog"), "Continue"));
			await save(user, await screen.findByRole("dialog"));
			expect(screen.queryByRole("alertdialog")).toBeNull();
			expect((await stored(PAST, PRESS.id)).notes).toBe("Heavy day");
			// This copy's own Undo has the restored entry
			await undo(user);
			expect((await stored(PAST, PRESS.id)).notes).toBe("old");
		});

		it.each(["before", "after"])(
			"D-3, D-6, M-24: a change elsewhere %s the Undo still gives a warning",
			async (when) => {
				const { user } = await pickCopied([[PAST, PRESS.id, OLD]]);
				const theirs = () => seedEntry(PAST, PRESS.id, { notes: "theirs" });
				if (when === "before") {
					await theirs();
					await user.click(screen.getByRole("button", { name: "Undo" }));
					await screen.findByText(/Undo restored nothing/);
				} else {
					await undo(user);
					await theirs();
				}
				await user.click(button(screen.getByRole("alertdialog"), "Continue"));
				await user.click(button(await screen.findByRole("dialog"), "Save"));
				expect(await screen.findByRole("alertdialog")).toHaveTextContent("was changed");
				expect((await stored(PAST, PRESS.id)).notes).toBe("theirs");
			}
		);

		it("D-3, D-6: the question goes when Undo empties the cell, and the user picks again", async () => {
			const { container, user } = await pickCopied([]);
			await undo(user);
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			expect(banner()).toBeVisible();
			await user.click(cellButton(container, PAST, ROWS.indexOf(PRESS)));
			await save(user, await screen.findByRole("dialog"));
			expect((await stored(PAST, PRESS.id)).notes).toBe("Heavy day");
		});
	});

	it("#216, M-22: a copy left with nothing writes nothing, and the toast has no Undo", async () => {
		const from = [NOW, SQUATS.id, { details: [log] }];
		const { dialog, user } = await copyTo(YOGA, PAST, { from });
		const writes = countEntryWrites();
		await save(user, dialog);
		expect(writes).toHaveLength(0);
		expect(toast()).toHaveTextContent(
			"skipped sets (1 value), reps (1 value) and kg (1 value), because yoga has no matching metric."
		);
		expect(within(toast()).queryByRole("button", { name: "Undo" })).toBeNull();
		await user.click(button(toast(), "Dismiss"));
		expect(toast()).toBeNull();
	});
});

describe("Leaving the Tracker during Duplicate", () => {
	// The whole app, with its navigation
	const setupApp = async () => {
		await seedTracker();
		await seedEntry(...source);
		await seedEntry(PAST, SQUATS.id, { notes: "old" });
		const { container } = await renderShell("/");
		await screen.findByText("squats");
		return { container, user: userEvent.setup({ delay: null }) };
	};
	// The header's links also stand in for the browser's Back, which works while a dialog covers the page
	const goTo = async (user, name, path) => {
		await user.click(screen.getByRole("link", { name: (text) => text.includes(name) }));
		expect(getPath()).toBe(path);
	};
	const leave = (user) => goTo(user, "Statistics", "/statistics");
	const goBack = (user) => goTo(user, "Tracker", "/");
	// The row's name, since a dialog that stayed open shows "squats" too
	const trackerRow = () => screen.findByText("squats", { selector: ".tracker-target__name" });
	const comeBack = async (user) => {
		await goBack(user);
		await trackerRow();
	};
	const expectNoDuplicate = () => {
		expect(screen.queryByText("Pick a day to copy to")).toBeNull();
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(screen.queryByRole("dialog")).toBeNull();
	};

	it("D-1: ends the pick mode, and the source's modal doesn't return", async () => {
		const { container, user } = await setupApp();
		await startDuplicate(user, container);
		await screen.findByText("Pick a day to copy to");
		await leave(user);
		expectNoDuplicate();

		// Nor on the way back, where a cell opens as usual
		await comeBack(user);
		expectNoDuplicate();
		await user.keyboard("{Escape}");
		expectNoDuplicate();
		const dialog = await openCell(user, container, PAST, ROW.squats);
		expect(notesOf(dialog)).toHaveValue("old");
	});

	it("D-1, D-3: ends the pick mode while the confirmation is open", async () => {
		const { container, user } = await setupApp();
		await startDuplicate(user, container);
		await screen.findByText("Pick a day to copy to");
		await pick(user, container, PAST);
		await screen.findByRole("alertdialog");
		await leave(user);
		expectNoDuplicate();
		await comeBack(user);
		expectNoDuplicate();
	});

	it("D-1: ends the pick mode while the destination is read", async () => {
		const { container, user } = await setupApp();
		await startDuplicate(user, container);
		await screen.findByText("Pick a day to copy to");
		const read = holdCellRead();
		await pick(user, container, FUTURE);
		await leave(user);
		await read.release();
		expectNoDuplicate();
	});

	it.each([
		["stays away", async () => {}, async () => {}],
		// The held write also holds the Tracker's reads, so its rows show only after it
		["comes back", goBack, trackerRow],
	])(
		"D-1, D-5: #217: the pick mode doesn't start when the user leaves during the source's write and %s",
		async (_name, then, afterWrite) => {
			const { container, user } = await setupApp();
			const dialog = await openCell(user, container, NOW, ROW.squats);
			await user.type(notesOf(dialog), ", edited");
			const release = await holdWrites();
			await user.click(button(dialog, "Duplicate"));
			await leave(user);
			await then(user);
			await release();

			await closed();
			await afterWrite();
			expectNoDuplicate();
			expect((await stored(NOW, SQUATS.id)).notes).toBe("Heavy day, edited");
		}
	);

	it("A-8: #252: an Entry modal open while the user left is closed when they come back", async () => {
		const { container, user } = await setupApp();
		await openCell(user, container, NOW, ROW.squats);
		await leave(user);
		await comeBack(user);
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
