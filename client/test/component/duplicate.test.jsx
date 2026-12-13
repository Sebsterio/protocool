// Duplicate (spec: tracker.md, D-1 to D-5): the pick mode, the confirmation and the copy. Written before the code (#160);
// #162 built it.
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
	entryRecords,
	fixToday,
	holdCellRead,
	line,
	lineItems,
	openCell,
	seedEntry,
	seedTracker,
	setupTracker,
	sleep,
	stored,
} from "./entry-support.js";
import { getPath, renderShell } from "./render.jsx";
import { holdWrites } from "./writes.js";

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
	});

	it("D-1: Escape cancels the pick mode, and the source's modal returns", async () => {
		const { container, user } = await setupTracker([source]);
		await startDuplicate(user, container);
		await screen.findByText("Pick a day to copy to");

		await user.keyboard("{Escape}");
		const dialog = await screen.findByRole("dialog");
		expect(notesOf(dialog)).toHaveValue("Heavy day");
		expect(screen.queryByText("Pick a day to copy to")).toBeNull();
	});

	it("T-5, D-1: row headers do nothing in pick mode, nor while the confirmation is open", async () => {
		const { container, user } = await setupTracker([source, [PAST, SQUATS.id, { notes: "old" }]]);
		await startDuplicate(user, container);
		await screen.findByText("Pick a day to copy to");
		await user.click(screen.getByText("stretch"));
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
		await sleep(50);
		expect(await stored(PAST, SQUATS.id)).toBeFalsy();
		await user.click(button(dialog, "Cancel"));
		await closed();
		await sleep(50);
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
		await sleep(50);
		expect((await stored(PAST, SQUATS.id)).notes).toBe("old entry"); // nothing written yet
		await user.click(button(ask, "Continue"));

		const dialog = await screen.findByRole("dialog");
		expect(notesOf(dialog)).toHaveValue("Heavy day");
		expect(lineItems(dialog)).toHaveLength(2);
		await sleep(50);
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
		await sleep(50);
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
		await user.click(button(dialog, "Duplicate"));
		await closed();

		await waitFor(async () =>
			expect((await stored(NOW, SQUATS.id)).notes).toBe("Edited, not saved")
		);
		await pick(user, container, PAST);
		const copyDialog = await screen.findByRole("dialog");
		expect(notesOf(copyDialog)).toHaveValue("Edited, not saved");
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
	const comeBack = async (user) => {
		await goTo(user, "Tracker", "/");
		await screen.findByText("squats");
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
		["stays away", async () => {}],
		["comes back", comeBack],
	])(
		"D-1, D-5: #217: the pick mode doesn't start when the user leaves during the source's write and %s",
		async (_name, then) => {
			const { container, user } = await setupApp();
			const dialog = await openCell(user, container, NOW, ROW.squats);
			await user.type(notesOf(dialog), ", edited");
			const release = await holdWrites();
			await user.click(button(dialog, "Duplicate"));
			await leave(user);
			await then(user);
			await release();

			await closed();
			expectNoDuplicate();
			expect((await stored(NOW, SQUATS.id)).notes).toBe("Heavy day, edited");
		}
	);

	it("D-1: Duplicate works in an Entry modal that stayed open while the user left and came back", async () => {
		const { container, user } = await setupApp();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await leave(user);
		await comeBack(user);
		await user.click(button(dialog, "Duplicate"));
		expect(await screen.findByText("Pick a day to copy to")).toBeVisible();
	});
});
