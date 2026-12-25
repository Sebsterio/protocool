// Duplicate and Move from the Entry modal (spec: tracker.md, M-18, D-1): the pick mode starts once the modal has stored its
// edits, and cancelling it brings the modal back. The write itself is the quick bar's: transfer.test.jsx.
import { saveAppearance } from "@/data/appearance.ts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	FUTURE,
	MEDIUM_LEVEL,
	NOW,
	PAST,
	ROW,
	SQUATS,
	cellButton,
	entryOf,
	fixToday,
	line,
	lineItems,
	openCell,
	pressDone,
	scrollAhead,
	seedEntry,
	seedTracker,
	setupTracker,
	stored,
} from "./entry-support.js";
import { getPath, renderShell } from "./render.jsx";
import { holdWrites } from "./writes.js";

fixToday();
afterEach(() => vi.restoreAllMocks());

const log = line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 });
const plan = line({ "m-sets": 4, "m-reps": 8, "m-kg": 25 }, false);
// The source: today's squats, a log and a plan, a done level and notes
const DATA = { details: [log, plan], level: MEDIUM_LEVEL, notes: "Heavy day" };
const source = [NOW, SQUATS.id, DATA];
const KINDS = [
	["Duplicate", "Pick a day to copy to"],
	["Move", "Pick a day to move to"],
];

const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const button = (scope, name) => within(scope).getByRole("button", { name });
const startPick = async (user, container, kind = "Duplicate") => {
	const dialog = await openCell(user, container, NOW, ROW.squats);
	await user.click(button(dialog, kind));
	await closed();
};
const pick = async (user, container, offset) => {
	await user.click(cellButton(container, offset, ROW.squats));
};
const notesOf = (dialog) => within(dialog).getByRole("textbox", { name: "Notes" });
const toast = () => screen.queryByRole("status");
/** Empties the entry in the modal and closes it, which brings the toast with Undo (M-28). */
const emptyModal = async (user, dialog) => {
	for (const _ of lineItems(dialog)) await user.click(button(dialog, "Remove line 1"));
	await user.clear(notesOf(dialog));
	await user.click(button(dialog, "None"));
	await closed();
};
const undo = async (user) => {
	await user.click(await screen.findByRole("button", { name: "Undo" }));
	await waitFor(() => expect(toast()).toBeNull());
};

describe("Duplicate and Move from the modal", () => {
	it.each(KINDS)("D-1: %s shows a banner; Cancel restores the modal", async (kind, text) => {
		const { container, user } = await setupTracker([source]);
		await startPick(user, container, kind);

		const banner = await screen.findByRole("status");
		expect(banner).toHaveTextContent(text);
		await user.click(button(banner, "Cancel"));

		const dialog = await screen.findByRole("dialog");
		expect(notesOf(dialog)).toHaveValue("Heavy day");
		expect(toast()).toBeNull();
		await pressDone(user, dialog);
		expect(cellButton(container, NOW, ROW.squats)).toHaveFocus();
		expect(toast()).toBeNull(); // nothing was edited (M-28)
	});

	it.each([
		["Escape", (user) => user.keyboard("{Escape}")],
		["the source itself", (user, container) => pick(user, container, NOW)],
	])("D-1, D-7: %s cancels the pick mode, and the source's modal returns", async (_, cancel) => {
		const { container, user } = await setupTracker([source]);
		await startPick(user, container);
		await screen.findByText("Pick a day to copy to");
		cellButton(container, PAST, ROW.squats).focus();
		await cancel(user, container);
		const dialog = await screen.findByRole("dialog");
		expect(notesOf(dialog)).toHaveValue("Heavy day");
		expect(screen.queryByText("Pick a day to copy to")).toBeNull();
		await user.keyboard("{Escape}");
		await closed();
		expect(cellButton(container, NOW, ROW.squats)).toHaveFocus();
	});

	it("T-11, D-1: Escape in the sync status panel closes only the panel", async () => {
		const { container, user } = await setupTracker([source]);
		await startPick(user, container);
		const syncStatus = screen.getByRole("button", { name: /^Sync status/ });
		await user.click(syncStatus);
		await user.keyboard("{Escape}");
		expect(syncStatus).toHaveAttribute("aria-expanded", "false");
		expect(screen.getByText("Pick a day to copy to")).toBeVisible();
	});

	it.each(["before", "after"])(
		"T-10: focus returns to the table if the source leaves %s reopening",
		async (when) => {
			saveAppearance({ trackerSkin: "classic" }); // scrollAhead counts its columns
			const { container, user } = await setupTracker([source]);
			const table = screen.getByRole("region", { name: "Tracker table" });
			await startPick(user, container);
			if (when === "before") scrollAhead(container, ROW.squats);
			await user.click(button(await screen.findByRole("status"), "Cancel"));
			const dialog = await screen.findByRole("dialog");
			if (when === "after") scrollAhead(container, ROW.squats);
			await pressDone(user, dialog);
			expect(table).toHaveFocus();
		}
	);

	it("T-5, D-1: row headers do nothing in pick mode, nor while the confirmation is open", async () => {
		const { container, user } = await setupTracker([source, [PAST, SQUATS.id, { notes: "old" }]]);
		await startPick(user, container);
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
		await pressDone(user, await screen.findByRole("dialog"));
		await user.click(screen.getByText("stretch"));
		expect(await screen.findByRole("heading", { name: "Edit Target" })).toBeVisible();
	});

	it("D-7: the next cell clicked gets the copy at once, with one toast; Undo empties it again", async () => {
		const { container, user, seeded } = await setupTracker([source]);
		await startPick(user, container);
		await pick(user, container, PAST);
		expect(await screen.findByRole("button", { name: "Undo" })).toBeVisible();
		expect(toast()).toHaveTextContent("Copied squats, Thu Dec 10 2026 to squats, Wed Dec 09 2026.");
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(await stored(PAST, SQUATS.id)).toEqual(entryOf(PAST, SQUATS.id, DATA));
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
		await undo(user);
		expect(await stored(PAST, SQUATS.id)).toBeFalsy();
	});

	it("D-8: Move takes the entry away from the source's cell, and Undo restores both", async () => {
		const { container, user, seeded } = await setupTracker([source]);
		await startPick(user, container, "Move");
		await pick(user, container, FUTURE);
		await screen.findByRole("button", { name: "Undo" });
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
		expect((await stored(FUTURE, SQUATS.id)).details).toEqual([{ ...log, done: false }, plan]);
		await undo(user);
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
		expect(await stored(FUTURE, SQUATS.id)).toBeFalsy();
	});

	it("D-3: an occupied destination asks; Cancel leaves it, and Replace writes the copy", async () => {
		const { container, user, seeded } = await setupTracker([
			source,
			[PAST, SQUATS.id, { notes: "old entry" }],
		]);
		await startPick(user, container);
		await pick(user, container, PAST);
		await user.click(button(await screen.findByRole("alertdialog"), "Cancel"));
		expect(await stored(PAST, SQUATS.id)).toEqual(seeded[1]);
		expect(screen.getByText("Pick a day to copy to")).toBeVisible();

		await pick(user, container, PAST);
		await user.click(button(await screen.findByRole("alertdialog"), "Replace"));
		await screen.findByRole("button", { name: "Undo" });
		expect(await stored(PAST, SQUATS.id)).toEqual(entryOf(PAST, SQUATS.id, DATA));
	});

	it.each(KINDS)("D-1, M-30: %s first stores the source's edits, Custom's too", async (kind) => {
		const { container, user } = await setupTracker([source]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.clear(notesOf(dialog));
		await user.type(notesOf(dialog), "Edited");
		await user.click(button(dialog, "Custom"));
		await user.type(within(dialog).getByRole("spinbutton", { name: "Intensity" }), "{Backspace}7");
		await user.click(button(dialog, kind));
		await closed();
		expect(toast()).toHaveTextContent("Pick a day to"); // only the banner: no toast about the edits
		const edited = { notes: "Edited", level: { intensity: 7, recovery: 1, done: true } };
		expect(await stored(NOW, SQUATS.id)).toMatchObject(edited);

		await pick(user, container, PAST);
		await screen.findByRole("button", { name: "Undo" });
		expect(await stored(PAST, SQUATS.id)).toMatchObject(edited);
	});

	it("D-1, M-28: after a cancelled pick, Undo still goes back to when the modal first opened", async () => {
		const { container, user, seeded } = await setupTracker([source]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(notesOf(dialog), ", edited");
		await user.click(button(dialog, "Duplicate"));
		await user.click(button(await screen.findByRole("status"), "Cancel"));
		const again = await screen.findByRole("dialog");
		expect(notesOf(again)).toHaveValue("Heavy day, edited");
		await emptyModal(user, again);
		await undo(user);
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
	});

	it("D-1, M-28: a part that changed elsewhere during the pick stays as it is then", async () => {
		const { container, user } = await setupTracker([source]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(notesOf(dialog), ", edited");
		await user.click(within(lineItems(dialog)[1]).getByRole("checkbox", { name: "Done" }));
		await user.click(button(dialog, "Duplicate"));
		await screen.findByText("Pick a day to copy to");
		const now = await stored(NOW, SQUATS.id);
		await seedEntry(NOW, SQUATS.id, { ...now, notes: "theirs" });
		await user.keyboard("{Escape}");
		const again = await screen.findByRole("dialog");
		expect(notesOf(again)).toHaveValue("theirs");
		await emptyModal(user, again);
		await undo(user);
		expect(await stored(NOW, SQUATS.id)).toEqual(
			entryOf(NOW, SQUATS.id, { ...DATA, notes: "theirs" })
		);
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
		await startPick(user, container);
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
		await startPick(user, container);
		await screen.findByText("Pick a day to copy to");
		await pick(user, container, PAST);
		await screen.findByRole("alertdialog");
		await leave(user);
		expectNoDuplicate();
		await comeBack(user);
		expectNoDuplicate();
	});

	it.each([
		["stays away", async () => {}, async () => {}],
		// The held write also holds the Tracker's reads, so its rows show only after it
		["comes back", goBack, trackerRow],
	])(
		"D-1, M-30: #217: the pick mode doesn't start when the user leaves during the source's write and %s",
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
