// An entry that changed elsewhere (in another tab, or by a sync) while something here was about to replace it (#219): the
// warning before an overwrite (M-24), Delete and its Undo (M-17), and Duplicate's destination (D-3). "Elsewhere" writes
// straight to the database, as a second tab does. The comparison itself: entry-versions.test.ts.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GUARD_MS } from "@/containers/entry-modal/components";

import { saveEntry } from "../unit/support/entries.ts";

import {
	LIGHT,
	MEDIUM_LEVEL,
	NOW,
	PAST,
	PLAIN,
	ROW,
	SQUATS,
	SQUATS_LINE,
	TODAY,
	cellButton,
	dayDate,
	entryOf,
	fixToday,
	levelButton,
	openCell,
	seedEntry,
	setupTracker,
	stored,
} from "./entry-support.js";
import { countEntryWrites, failWrites, holdWrites } from "./writes.js";

// `performance` too: the warning measures how long it has been open with it
fixToday({ also: ["performance"] });

const BANNER = "Pick a day to copy to";
const SEED = { details: [SQUATS_LINE], level: MEDIUM_LEVEL, notes: "before" };
const EDITED = { ...SEED, notes: "before, edited" };
const THEIRS = { details: [], level: MEDIUM_LEVEL, notes: "theirs" };

const button = (scope, name) => within(scope).getByRole("button", { name });
const modal = () => screen.getByRole("dialog");
const notes = () => within(modal()).getByRole("textbox", { name: "Notes" });
const warning = () => screen.findByRole("alertdialog");
const noWarning = () => expect(screen.queryByRole("alertdialog")).toBeNull();
// Overwrite, once the warning has been open long enough to be read
const overwrite = (user, dialog) => {
	vi.advanceTimersByTime(GUARD_MS);
	return user.click(button(dialog, "Overwrite"));
};
const gone = (role) => waitFor(() => expect(screen.queryByRole(role)).toBeNull());
const closed = async () => {
	await gone("dialog");
	noWarning();
};
const picking = async () => {
	expect(await screen.findByText(BANNER)).toBeVisible();
	expect(screen.queryByRole("dialog")).toBeNull();
	noWarning();
};

const changeElsewhere = (extra = THEIRS, offset = NOW) => seedEntry(offset, SQUATS.id, extra);
const deleteElsewhere = (offset = NOW) => saveEntry(dayDate(offset), SQUATS.id, null);
const expectStored = async (extra, offset = NOW) => {
	const entry = await stored(offset, SQUATS.id);
	if (extra) expect(entry).toEqual(entryOf(offset, SQUATS.id, extra));
	else expect(entry).toBeUndefined();
};

const open = async (seed = SEED) => {
	const setup = await setupTracker(seed ? [[NOW, SQUATS.id, seed]] : []);
	const dialog = await openCell(setup.user, setup.container, NOW, ROW.squats);
	return { ...setup, dialog };
};
const openEdited = async () => {
	const setup = await open();
	await setup.user.type(notes(), ", edited");
	return setup;
};

const tapped = { levelId: LIGHT.id, intensity: LIGHT.intensity, recovery: 0, done: true };
// Everything that saves the entry: the action, what it stores, and what follows it
const ACTIONS = [
	["M-20", "Save", (d) => button(d, "Save"), EDITED, closed],
	["M-12", "a level tap", (d) => levelButton(d, "Light"), { ...EDITED, level: tapped }, closed],
	["M-14", "Clear level", (d) => button(d, "Clear level"), { ...EDITED, level: null }, closed],
	["D-5", "Duplicate", (d) => button(d, "Duplicate"), EDITED, picking],
];

describe("The warning before an overwrite (M-24)", () => {
	it.each(ACTIONS)(
		"M-24, %s: #219: %s warns and writes nothing; Cancel keeps the edits, Overwrite carries it out",
		async (_id, _name, control, result, followUp) => {
			const { dialog, user } = await openEdited();
			await changeElsewhere();
			const writes = countEntryWrites();
			await user.click(control(dialog));

			const first = await warning();
			expect(first).toHaveTextContent("squats on Thu Dec 10 2026 was changed in another tab or on");
			expect(button(first, "Cancel")).toHaveFocus();
			expect(modal()).toBe(dialog);
			expect(writes).toHaveLength(0);
			await user.click(button(first, "Cancel"));

			await gone("alertdialog");
			expect(modal()).toBe(dialog);
			expect(notes()).toHaveValue(EDITED.notes);
			expect(control(dialog)).toHaveFocus();
			expect(writes).toHaveLength(0);
			await expectStored(THEIRS);

			// Cancel accepted nothing: the same action asks again
			await user.click(control(dialog));
			await overwrite(user, await warning());
			await followUp();
			await expectStored(result);
			expect(writes).toHaveLength(1);
		}
	);

	it("M-24, M-15: tapping Custom again warns before overwriting a newer entry", async () => {
		const { dialog, user } = await openEdited();
		await user.click(button(dialog, "Custom"));
		await user.clear(within(dialog).getByRole("spinbutton", { name: "Intensity" }));
		await changeElsewhere();
		const writes = countEntryWrites();
		await user.click(button(dialog, "Custom"));
		await warning();
		expect(writes).toHaveLength(0);
		await expectStored(THEIRS);
	});

	it("M-24, M-23: #215: Mark done warns and writes nothing; Overwrite carries it out", async () => {
		const planned = { intensity: 7, recovery: 5, done: false };
		const { dialog, user } = await open({ ...SEED, level: planned });
		await user.type(notes(), ", edited");
		await changeElsewhere();
		const writes = countEntryWrites();
		await user.click(button(dialog, "Mark done"));

		const first = await warning();
		expect(writes).toHaveLength(0);
		await user.click(button(first, "Cancel"));
		await gone("alertdialog");
		expect(notes()).toHaveValue(EDITED.notes);
		await expectStored(THEIRS);

		await user.click(button(dialog, "Mark done"));
		await overwrite(user, await warning());
		await closed();
		await expectStored({ ...EDITED, level: { ...planned, done: true } });
	});

	it.each([
		["Save", closed],
		["Duplicate", picking],
	])("M-24: #211: %s in an unedited modal warns too", async (name, followUp) => {
		const { dialog, user } = await open();
		await changeElsewhere();
		await user.click(button(dialog, name));
		const ask = await warning();
		await expectStored(THEIRS);
		await overwrite(user, ask);
		await followUp();
		await expectStored(SEED);
	});

	it("M-24: #219: a change that commits just before the save warns", async () => {
		const { dialog, user } = await openEdited();
		const release = await holdWrites(() => changeElsewhere());
		await user.click(button(dialog, "Save"));
		noWarning();
		await release();
		await warning();
		await expectStored(THEIRS);
	});

	it("M-24: #219: a second change while the warning is open warns again, with the focus on Cancel", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		await user.click(button(dialog, "Save"));
		const first = await warning();
		const newer = { ...THEIRS, notes: "theirs, newer" };
		await changeElsewhere(newer);
		const writes = countEntryWrites();
		await overwrite(user, first);

		await waitFor(() =>
			expect(screen.getByRole("alertdialog")).toHaveTextContent("was changed again in another tab")
		);
		const second = screen.getByRole("alertdialog");
		expect(second).not.toBe(first); // a dialog of its own, so it's announced
		expect(button(second, "Cancel")).toHaveFocus();
		expect(writes).toHaveLength(0);
		await expectStored(newer);

		await user.click(button(second, "Cancel"));
		await gone("alertdialog");
		expect(button(dialog, "Save")).toHaveFocus();
		expect(notes()).toHaveValue(EDITED.notes);
		await user.click(button(dialog, "Save"));
		await overwrite(user, await warning());
		await closed();
		await expectStored(EDITED);
	});

	it("M-24: #219: an entry created in the empty cell meanwhile is a change", async () => {
		const { dialog, user } = await open(null);
		await user.type(notes(), "mine");
		await changeElsewhere();
		await user.click(button(dialog, "Save"));
		const ask = await warning();
		await expectStored(THEIRS);
		await overwrite(user, ask);
		await closed();
		await expectStored({ notes: "mine" });
	});

	it("M-24: #219: an entry deleted from the cell meanwhile is a change", async () => {
		const { dialog, user } = await openEdited();
		await deleteElsewhere();
		await user.click(button(dialog, "Save"));
		const ask = await warning();
		expect(ask).toHaveTextContent("was deleted in another tab or on another device");
		await expectStored(null);
		await overwrite(user, ask);
		await closed();
		await expectStored(EDITED);
	});

	it("M-24, M-22: #219: emptying an entry that changed meanwhile asks before it deletes it", async () => {
		const { dialog, user } = await open({ notes: "before" });
		await user.clear(notes());
		await changeElsewhere();
		await user.click(button(dialog, "Save"));
		const ask = await warning();
		await expectStored(THEIRS);
		await overwrite(user, ask);
		await closed();
		await expectStored(null);
	});

	it("M-24: #219: Overwrite ignores the second tap of a double tap that opened the warning", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		const writes = countEntryWrites();
		await user.click(levelButton(dialog, "Light"));
		const ask = await warning();
		vi.advanceTimersByTime(GUARD_MS - 1);
		await user.click(button(ask, "Overwrite"));
		expect(button(ask, "Overwrite")).toBeEnabled(); // not disabled, and nothing is being saved
		expect(await warning()).toBe(ask);

		vi.advanceTimersByTime(1);
		await user.click(button(ask, "Overwrite"));
		await closed();
		await expectStored({ ...EDITED, level: tapped });
		expect(writes).toHaveLength(1);
	});

	it("M-24: #219: a double click on Overwrite doesn't accept the second warning", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		await user.click(button(dialog, "Save"));
		const first = await warning();
		const newer = { ...THEIRS, notes: "theirs, newer" };
		await changeElsewhere(newer);
		await overwrite(user, first);
		await waitFor(() => expect(screen.getByRole("alertdialog")).not.toBe(first));
		const second = screen.getByRole("alertdialog");
		await user.click(button(second, "Overwrite"));
		expect(button(second, "Overwrite")).toBeEnabled();
		expect(await warning()).toBe(second);
		await expectStored(newer);

		await overwrite(user, second);
		await closed();
		await expectStored(EDITED);
	});

	// jsdom has no `inert`: that the keyboard can't reach the modal is tested in test/e2e/entries.spec.js
	it("M-24, A-8: #219: the modal is inert under the warning, and only then", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		await user.click(button(dialog, "Save"));
		const ask = await warning();
		expect(dialog.closest("[inert]")).not.toBeNull();
		expect(ask.closest("[inert]")).toBeNull();
		await user.click(button(ask, "Cancel"));
		await gone("alertdialog");
		expect(dialog.closest("[inert]")).toBeNull();
		expect(button(dialog, "Save")).toHaveFocus();
	});

	it.each([
		["Clear level", { level: MEDIUM_LEVEL }, () => {}],
		["Save", { notes: "before" }, (user) => user.clear(notes())],
	])(
		"M-24, M-14, M-22: #219: when %s leaves the entry empty, the warning says that Overwrite deletes",
		async (name, seed, edit) => {
			const { dialog, user } = await open(seed);
			await edit(user);
			await changeElsewhere();
			await user.click(button(dialog, name));
			const ask = await warning();
			expect(ask).toHaveTextContent("Overwrite deletes that version");
			expect(ask).not.toHaveTextContent("Overwrite replaces");
			await overwrite(user, ask);
			await closed();
			await expectStored(null);
		}
	);

	it("M-24: #219: otherwise the warning says that Overwrite replaces the newer version", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		await user.click(button(dialog, "Clear level")); // the lines and the notes stay
		expect(await warning()).toHaveTextContent("Overwrite replaces that version with yours");
	});

	it.each([
		["Escape", (user) => user.keyboard("{Escape}")],
		[
			"a click outside",
			() => fireEvent.click([...globalThis.document.querySelectorAll(".modal__bg")].at(-1)),
		],
	])("M-24: #219: %s cancels the warning and not the modal", async (_name, leave) => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		await user.click(button(dialog, "Save"));
		await warning();
		await leave(user);
		await gone("alertdialog");
		expect(modal()).toBe(dialog);
		expect(notes()).toHaveValue(EDITED.notes);
		await expectStored(THEIRS);
	});

	it("A-8: a held Escape closes only the warning, and the edits stay", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		await user.click(button(dialog, "Save"));
		await warning();
		await user.keyboard("{Escape>3/}");
		await gone("alertdialog");
		expect(modal()).toBe(dialog);
		expect(notes()).toHaveValue(EDITED.notes);
	});

	it("M-24: #212: Overwrite blocks both dialogs until it commits; a failure keeps them, with the alert", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		await user.click(button(dialog, "Save"));
		const ask = await warning();
		const owners = () => [...globalThis.document.querySelectorAll('[aria-owns~="alert"]')];
		expect(owners()).toEqual([ask]); // the alert belongs to the dialog on top (#211, step 5)

		const release = await holdWrites();
		const recover = failWrites();
		await overwrite(user, ask);
		for (const control of dialog.querySelectorAll("button, input, textarea"))
			expect(control).toBeDisabled();
		await user.keyboard("{Escape}");
		expect(await warning()).toBe(ask);
		await release();

		expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
		expect(await warning()).toBe(ask);
		await expectStored(THEIRS);
		recover();
		await user.click(button(ask, "Cancel"));
		await gone("alertdialog");
		expect(owners()).toEqual([dialog]);
		await user.click(button(dialog, "Save"));
		await overwrite(user, await warning());
		await closed();
		await expectStored(EDITED);
	});
});

describe("Nothing to write never warns (M-24)", () => {
	it("M-24, M-22: #219: a modal that opened empty and still is leaves what the cell holds by now", async () => {
		const { dialog, user } = await open(null);
		await changeElsewhere();
		const writes = countEntryWrites();
		await user.click(button(dialog, "Save"));
		await closed();
		await expectStored(THEIRS);
		expect(writes).toHaveLength(0);
	});

	it("M-24, M-22: #219: so does one whose text was typed and removed after a warning", async () => {
		const { dialog, user } = await open(null);
		await user.type(notes(), "mine");
		await changeElsewhere();
		await user.click(button(dialog, "Save"));
		await user.click(button(await warning(), "Cancel"));
		await gone("alertdialog");
		await user.clear(notes());
		await user.click(button(dialog, "Save"));
		await closed();
		await expectStored(THEIRS);
	});

	it.each(["Save", "Duplicate"])(
		"M-24, M-22: #219: %s of an emptied entry that is already gone closes the modal",
		async (name) => {
			const { dialog, user } = await open({ notes: "before" });
			await user.clear(notes());
			await deleteElsewhere();
			const writes = countEntryWrites();
			await user.click(button(dialog, name));
			await closed();
			expect(screen.queryByRole("status")).toBeNull(); // no toast, and no pick mode
			await expectStored(null);
			expect(writes).toHaveLength(0);
		}
	);
});

describe("Nothing to overwrite never warns (M-24)", () => {
	it("M-24: #219: an entry created and deleted elsewhere in a cell that opened empty", async () => {
		const { dialog, user } = await open(null);
		await user.type(notes(), "mine");
		await changeElsewhere();
		await deleteElsewhere();
		await user.click(button(dialog, "Save"));
		await closed();
		await expectStored({ notes: "mine" });
	});
});

describe("The app's own write is no change (M-24)", () => {
	// Edits the open modal once more and saves it, which must not warn
	const saveOnce = async (user, text) => {
		await user.type(notes(), text);
		await user.click(button(modal(), "Save"));
		await closed();
	};

	it("M-24: #219: save, reopen and save", async () => {
		const { container, user } = await open(null);
		await saveOnce(user, "one");
		await openCell(user, container, NOW, ROW.squats);
		await saveOnce(user, ", two");
		await expectStored({ notes: "one, two" });
	});

	it.each([
		["Cancel", (user) => user.click(button(screen.getByRole("status"), "Cancel"))],
		["Escape", (user) => user.keyboard("{Escape}")],
	])("M-24, D-1: #219: Duplicate, %s, and the source saves again", async (_name, cancel) => {
		const { dialog, user } = await openEdited();
		await user.click(button(dialog, "Duplicate"));
		await picking();
		await cancel(user);
		await screen.findByRole("dialog");
		await saveOnce(user, ", more");
		await expectStored({ ...SEED, notes: "before, edited, more" });
	});

	it("M-24, D-1: #219: Duplicate over a newer version, Cancel, and the source saves again", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		await user.click(button(dialog, "Duplicate"));
		await overwrite(user, await warning());
		await picking();
		await user.keyboard("{Escape}");
		await screen.findByRole("dialog");
		await saveOnce(user, ", more");
		await expectStored({ ...SEED, notes: "before, edited, more" });
	});

	it("M-24, D-2: #219: the copy saves over a destination that is as it was picked", async () => {
		const { container, dialog, user } = await open();
		await seedEntry(PAST, SQUATS.id, THEIRS);
		await user.click(button(dialog, "Duplicate"));
		await picking();
		await user.click(cellButton(container, PAST, ROW.squats));
		await user.click(button(await warning(), "Continue"));
		await screen.findByRole("dialog");
		await saveOnce(user, ", copied");
		await expectStored({ ...SEED, notes: "before, copied" }, PAST);
	});

	it("M-24, M-17: #219: Delete, Undo, reopen and save", async () => {
		const { container, dialog, user } = await open();
		await user.click(button(dialog, "Delete"));
		await user.click(button(await screen.findByRole("status"), "Undo"));
		await gone("status");
		await openCell(user, container, NOW, ROW.squats);
		await saveOnce(user, ", edited");
		await expectStored(EDITED);
	});
});

describe("Duplicate's cells", () => {
	it("M-24, D-1: #219: a source that changed during the pick mode warns when it is saved again", async () => {
		const { dialog, user } = await open();
		await user.click(button(dialog, "Duplicate"));
		await picking();
		await changeElsewhere();
		await user.keyboard("{Escape}");
		await user.click(button(await screen.findByRole("dialog"), "Save"));
		await warning();
		await expectStored(THEIRS);
	});

	it("D-3, M-24: #219: an entry that appears in the empty cell after it was picked is a change", async () => {
		const { container, dialog, user } = await open();
		await user.click(button(dialog, "Duplicate"));
		await picking();
		await user.click(cellButton(container, PAST, ROW.squats));
		const copy = await screen.findByRole("dialog");
		await changeElsewhere(THEIRS, PAST);
		await user.click(button(copy, "Save"));
		const ask = await warning();
		await expectStored(THEIRS, PAST);
		await overwrite(user, ask);
		await closed();
		await expectStored(SEED, PAST);
	});

	it.each(["before", "after"])(
		"D-3, M-24: #219: a destination that changes %s the confirmation is a change",
		async (when) => {
			const { container, dialog, user } = await open();
			await changeElsewhere({ notes: "old" }, PAST);
			await user.click(button(dialog, "Duplicate"));
			await picking();
			await user.click(cellButton(container, PAST, ROW.squats));
			const confirm = await warning();
			if (when === "before") await changeElsewhere(THEIRS, PAST);
			await user.click(button(confirm, "Continue"));
			const copy = await screen.findByRole("dialog");
			if (when === "after") await changeElsewhere(THEIRS, PAST);
			await user.click(button(copy, "Save"));
			expect(await warning()).toHaveTextContent("squats on Wed Dec 09 2026 was changed");
			await expectStored(THEIRS, PAST);
		}
	);
});

describe("The Undo of a copy that skipped values (D-6)", () => {
	it("D-6, M-24: after an Overwrite, Undo restores the version that it replaced, not the one picked", async () => {
		const { container, dialog, user } = await open();
		const picked = { notes: "as picked" };
		await seedEntry(PAST, PLAIN.id, picked);
		await user.click(button(dialog, "Duplicate"));
		await picking();
		await user.click(cellButton(container, PAST, ROW.plain));
		await user.click(button(await warning(), "Continue"));
		const copy = await screen.findByRole("dialog");
		const newer = await seedEntry(PAST, PLAIN.id, { notes: "theirs" });
		await user.click(button(copy, "Save"));
		const ask = await warning();
		expect(screen.queryByRole("status")).toBeNull();
		await overwrite(user, ask);
		await closed();
		expect((await stored(PAST, PLAIN.id)).notes).toBe("before");

		await user.click(button(screen.getByRole("status"), "Undo"));
		await gone("status");
		expect(await stored(PAST, PLAIN.id)).toEqual(newer);
	});
});

describe("Delete and its Undo (M-17)", () => {
	const toast = () => screen.queryByRole("status");

	it("M-17: #219: Delete never asks: it deletes a changed entry as it is now, which Undo restores", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere();
		await user.click(button(dialog, "Delete"));
		await closed();
		expect(await screen.findByRole("status")).toHaveTextContent(
			"Deleted squats, Thu Dec 10 2026: a done level and notes." // no line: that was the old version
		);
		await expectStored(null);
		await user.click(button(toast(), "Undo"));
		await gone("status");
		await expectStored(THEIRS);
	});

	it("M-17: #219: Delete of an entry that is already gone writes nothing and shows no toast", async () => {
		const { dialog, user } = await open();
		await deleteElsewhere();
		const writes = countEntryWrites();
		await user.click(button(dialog, "Delete"));
		await closed();
		expect(toast()).toBeNull();
		expect(writes).toHaveLength(0);
	});

	it.each([
		["an entry saved there", () => changeElsewhere(), THEIRS],
		[
			"an entry saved and deleted there",
			() => changeElsewhere().then(() => deleteElsewhere()),
			null,
		],
	])(
		"M-17: #219: Undo restores nothing over %s, and the toast says so",
		async (_, change, left) => {
			const { dialog, user } = await open();
			await user.click(button(dialog, "Delete"));
			await screen.findByRole("status");
			await change();
			const writes = countEntryWrites();
			await user.click(button(toast(), "Undo"));

			await waitFor(() => expect(toast()).toHaveTextContent("Undo restored nothing"));
			expect(toast()).toHaveTextContent("Deleted squats, Thu Dec 10 2026");
			expect(within(toast()).queryByRole("button", { name: "Undo" })).toBeNull();
			expect(button(toast(), "Dismiss")).toHaveFocus();
			expect(writes).toHaveLength(0);
			await expectStored(left);
			expect(screen.queryByRole("alert")).toBeNull();

			await user.click(button(toast(), "Dismiss"));
			expect(toast()).toBeNull();
		}
	);

	it("M-17: #219: the toast that says so stays for another 10 seconds", async () => {
		const { dialog, user } = await open();
		// Only the clock and the timeouts are faked (the fake IndexedDB needs the rest); time still advances by itself
		vi.useRealTimers();
		vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(TODAY);
		const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
		await user.click(button(dialog, "Delete"));
		await screen.findByRole("status");
		await wait(8000);
		await changeElsewhere();
		await user.click(button(toast(), "Undo"));
		await waitFor(() => expect(toast()).toHaveTextContent("Undo restored nothing"));
		await wait(8000);
		expect(toast()).toHaveTextContent("Undo restored nothing");
		await wait(3000);
		expect(toast()).toBeNull();
	});
});
