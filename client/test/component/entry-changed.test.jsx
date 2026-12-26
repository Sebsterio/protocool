// An entry that changes elsewhere (in another tab, or by a sync) while its modal is open (spec: tracker.md, M-24, M-28):
// what shows, what warns, and what Undo goes back to; and a deletion's Undo (M-17). "Elsewhere" writes straight to the
// database, as a second tab does. The rules without React: entry-draft.test.ts; the write: entry-versions.test.ts.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GUARD_MS } from "@/containers/entry-modal/components";

import { saveEntry } from "../unit/support/entries.ts";

import {
	LIGHT,
	MEDIUM_LEVEL,
	NOW,
	ROW,
	SQUATS,
	SQUATS_LINE,
	TODAY,
	cellButton,
	clearCell,
	dayDate,
	entryOf,
	fixToday,
	levelButton,
	line,
	lineItems,
	openCell,
	pressDone,
	seedEntry,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";
import { countEntryWrites, failWrites, holdWrites } from "./writes.js";

// `performance` too: the warning measures how long it has been open with it
fixToday({ also: ["performance"] });

const SEED = { details: [SQUATS_LINE], level: MEDIUM_LEVEL, notes: "before" };
const THEIR_LINE = line({ "m-sets": 9, "m-reps": 9, "m-kg": 9 });
const tapped = { levelId: LIGHT.id, intensity: LIGHT.intensity, recovery: 0, done: true };

const button = (scope, name) => within(scope).getByRole("button", { name });
const modal = () => screen.getByRole("dialog");
const notes = () => within(modal()).getByRole("textbox", { name: "Notes" });
const sets = (i = 0) => within(lineItems(modal())[i]).getByRole("spinbutton", { name: "sets" });
const warning = () => screen.findByRole("alertdialog", { name: "Overwrite the newer version?" });
const noWarning = () => expect(screen.queryByRole("alertdialog")).toBeNull();
// A choice, once the warning has been open long enough to be read
const choose = (user, dialog, name) => {
	vi.advanceTimersByTime(GUARD_MS);
	return user.click(button(dialog, name));
};
const gone = (role) => waitFor(() => expect(screen.queryByRole(role)).toBeNull());
const toast = () => screen.queryByRole("status");
const undo = async (user) => {
	await user.click(button(toast(), "Undo"));
	await gone("status");
};

const changeElsewhere = (extra) => act(() => seedEntry(NOW, SQUATS.id, { ...SEED, ...extra }));
const deleteElsewhere = () => act(() => saveEntry(dayDate(NOW), SQUATS.id, null));
const expectStored = async (extra) => {
	const entry = await stored(NOW, SQUATS.id);
	if (extra) expect(entry).toEqual(entryOf(NOW, SQUATS.id, extra));
	else expect(entry).toBeUndefined();
};

const open = async (seed = SEED) => {
	const setup = await setupTracker(seed ? [[NOW, SQUATS.id, seed]] : []);
	const dialog = await openCell(setup.user, setup.container, NOW, ROW.squats);
	return { ...setup, dialog };
};
/** The notes are edited, and stored. */
const openEdited = async () => {
	const setup = await open();
	await setup.user.type(notes(), ", mine");
	fireEvent.blur(notes());
	await waitFor(async () => expect((await stored(NOW, SQUATS.id)).notes).toBe("before, mine"));
	return setup;
};

describe("What changes elsewhere shows in the open modal (M-24)", () => {
	it("M-24: every part follows, and closing writes nothing and shows no toast", async () => {
		const { dialog, user } = await open();
		await changeElsewhere({
			details: [SQUATS_LINE, THEIR_LINE],
			level: { ...tapped },
			notes: "theirs",
		});
		await waitFor(() => expect(notes()).toHaveValue("theirs"));
		expect(sets(1)).toHaveValue("9");
		expect(levelButton(dialog, "Light")).toHaveAttribute("aria-pressed", "true");
		const writes = countEntryWrites();
		await pressDone(user, dialog);
		expect(writes).toHaveLength(0);
		expect(toast()).toBeNull();
	});

	it("M-24: a deletion shows as an empty entry, and the title stays (M-1)", async () => {
		const { dialog } = await open();
		await deleteElsewhere();
		await waitFor(() => expect(notes()).toHaveValue(""));
		expect(within(dialog).queryAllByRole("listitem")).toHaveLength(0);
		expect(within(dialog).getByRole("button", { name: "None" })).toHaveAttribute(
			"aria-pressed",
			"true"
		);
		expect(within(dialog).getByText("Edit entry")).toBeVisible();
	});

	it("M-24: the input that has the focus keeps it when its lines change", async () => {
		await open();
		act(() => sets().focus());
		await changeElsewhere({ details: [THEIR_LINE] });
		await waitFor(() => expect(sets()).toHaveValue("9"));
		expect(sets()).toHaveFocus();
	});

	it("M-24: a key that a number box ignores is no edit, so changes from elsewhere still show", async () => {
		const { user } = await open();
		await user.type(sets(), "x-");
		await changeElsewhere({ details: [THEIR_LINE] });
		await waitFor(() => expect(sets()).toHaveValue("9"));
	});

	it("M-24: a custom level from elsewhere fills the Custom inputs, but not over what was typed", async () => {
		const custom = { intensity: 4, recovery: 3, done: true };
		const { dialog, user } = await open({ ...SEED, level: custom });
		const intensity = () => within(dialog).getByRole("spinbutton", { name: "Intensity" });
		await changeElsewhere({ level: { ...custom, intensity: 5 } });
		await waitFor(() => expect(intensity()).toHaveValue("5"));
		await user.clear(intensity());
		await user.type(intensity(), "8");
		await changeElsewhere({ level: { ...custom, intensity: 6 } });
		await settleIo();
		expect(intensity()).toHaveValue("8");
	});

	it("M-24, M-15: a custom level from elsewhere doesn't open hidden inputs", async () => {
		const custom = { intensity: 4, recovery: 3, done: true };
		const { dialog, user } = await open({ ...SEED, level: custom });
		await user.click(within(dialog).getByRole("button", { name: "Custom (done)" }));
		// With a plan, or the level would show as done (M-32)
		await changeElsewhere({
			details: [{ ...SQUATS_LINE, done: false }],
			level: { ...custom, done: false },
		});
		const button = await within(dialog).findByRole("button", { name: "Custom (planned)" });
		expect(button).toHaveAttribute("aria-expanded", "false");
	});

	it("M-24, M-28: another part's change shows beside an edit, and never warns", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere({ details: [THEIR_LINE], notes: "before, mine" });
		await waitFor(() => expect(sets()).toHaveValue("9"));
		await user.type(notes(), "!");
		await pressDone(user, dialog);
		noWarning();
		await expectStored({ ...SEED, details: [THEIR_LINE], notes: "before, mine!" });
	});

	it("M-24: a change that only comes in the moment of the save is kept too", async () => {
		const { dialog, user } = await open();
		await user.type(notes(), ", mine");
		const release = await holdWrites(() =>
			seedEntry(NOW, SQUATS.id, { ...SEED, details: [THEIR_LINE] })
		);
		await user.click(button(dialog, "Done"));
		await release();
		await gone("dialog");
		await expectStored({ ...SEED, details: [THEIR_LINE], notes: "before, mine" });
	});
});

describe("The warning about the part being edited (M-24)", () => {
	it("M-24, M-20: the modal keeps the edit, which no longer counts as saved, and asks at the next one", async () => {
		const { dialog, user } = await openEdited();
		const saved = () => within(dialog).getByText("Saved", { selector: ".entry-saved" });
		await waitFor(() => expect(saved()).toHaveAttribute("data-shown", "true"));
		await changeElsewhere({ notes: "theirs" });
		await waitFor(() => expect(saved()).toHaveAttribute("data-shown", "false"));
		expect(notes()).toHaveValue("before, mine");
		noWarning();

		// An edit of another part doesn't ask
		await user.click(button(dialog, "Add log"));
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).details).toHaveLength(2));
		noWarning();

		await user.type(notes(), "!");
		act(() => notes().blur());
		const ask = await warning();
		expect(ask).toHaveTextContent("The note of squats on Thu Dec 10 2026 was changed in another");
		expect(ask).toHaveTextContent("Overwrite replaces that version with yours.");
		expect(button(ask, "Cancel")).toHaveFocus();
		expect((await stored(NOW, SQUATS.id)).notes).toBe("theirs");
	});

	it("M-24: Overwrite on closing stores the edit and closes", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere({ notes: "theirs" });
		await user.click(button(dialog, "Done"));
		await choose(user, await warning(), "Overwrite");
		await gone("dialog");
		noWarning();
		await expectStored({ ...SEED, notes: "before, mine" });
	});

	it("M-24, M-28: Undo of an emptied entry goes back to the version that Overwrite replaced", async () => {
		const { container, user } = await setupTracker([[NOW, SQUATS.id, { notes: "before" }]]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.clear(notes());
		await act(() => seedEntry(NOW, SQUATS.id, { notes: "theirs" }));
		await user.click(button(dialog, "Done"));
		await choose(user, await warning(), "Overwrite");
		await gone("dialog");
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
		await undo(user);
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).notes).toBe("theirs"));
	});

	it("M-24, M-28: Use the newer one drops the edit, closes, and leaves nothing to undo", async () => {
		const { container, user } = await setupTracker([[NOW, SQUATS.id, { notes: "before" }]]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(notes(), ", mine");
		await deleteElsewhere();
		await user.click(button(dialog, "Done"));
		await choose(user, await warning(), "Use the newer one");
		await gone("dialog");
		await expectStored(null);
		expect(toast()).toBeNull();
	});

	it("M-24: Cancel keeps the edit in the modal, and closing asks again", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere({ notes: "theirs" });
		const done = button(dialog, "Done");
		await user.click(done);
		await user.click(button(await warning(), "Cancel"));
		await gone("alertdialog");
		expect(modal()).toBe(dialog);
		expect(notes()).toHaveValue("before, mine");
		expect(done).toHaveFocus();
		await expectStored({ ...SEED, notes: "theirs" });
		await user.click(done);
		expect(await warning()).toBeVisible();
	});

	it("M-24: while the modal stays open, Use the newer one shows the other version, which can be edited", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere({ notes: "theirs" });
		await user.type(notes(), "!");
		act(() => notes().blur());
		await choose(user, await warning(), "Use the newer one");
		await gone("alertdialog");
		expect(notes()).toHaveValue("theirs");
		await user.type(notes(), " and mine");
		await pressDone(user, dialog);
		noWarning();
		await expectStored({ ...SEED, notes: "theirs and mine" });
	});

	it("M-24: the level is stored first and never warns; Cancel doesn't take it back", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere({ notes: "theirs", level: null });
		await user.click(levelButton(dialog, "Light"));
		await user.click(button(await warning(), "Cancel"));
		await gone("alertdialog");
		await expectStored({ ...SEED, level: tapped, notes: "theirs" });
		expect(levelButton(dialog, "Light")).toHaveAttribute("aria-pressed", "true");

		await user.click(button(dialog, "Done"));
		await choose(user, await warning(), "Overwrite");
		await gone("dialog");
		await expectStored({ ...SEED, level: tapped, notes: "before, mine" });
	});

	it("M-24: lines and notes each ask in their own warning", async () => {
		const { dialog, user } = await openEdited();
		await user.click(button(dialog, "Remove line 1"));
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).details).toEqual([]));
		await changeElsewhere({ details: [THEIR_LINE], notes: "theirs" });
		await user.click(button(dialog, "Done"));
		const lines = await warning();
		expect(lines).toHaveTextContent("The lines of squats on Thu Dec 10 2026 were changed in");
		expect(lines).toHaveTextContent("You left no lines, so Overwrite deletes that version.");
		await choose(user, lines, "Overwrite");
		await waitFor(() => expect(screen.getByRole("alertdialog")).toHaveTextContent("The note of"));
		expect(screen.getByRole("alertdialog")).not.toHaveTextContent("changed again");
		await choose(user, screen.getByRole("alertdialog"), "Use the newer one");
		await gone("dialog");
		await expectStored({ ...SEED, details: [], notes: "theirs" });
	});

	it("M-24: a change while the warning is open warns again, in a new dialog with the focus on Cancel", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere({ notes: "theirs" });
		await user.click(button(dialog, "Done"));
		const first = await warning();
		await changeElsewhere({ notes: "theirs, newer" });
		await choose(user, first, "Overwrite");
		await waitFor(() => expect(screen.getByRole("alertdialog")).toHaveTextContent("changed again"));
		const second = screen.getByRole("alertdialog");
		expect(second).not.toBe(first);
		expect(button(second, "Cancel")).toHaveFocus();
		await expectStored({ ...SEED, notes: "theirs, newer" });
		await choose(user, second, "Overwrite");
		await gone("dialog");
		await expectStored({ ...SEED, notes: "before, mine" });
	});

	it("M-24: a part deleted elsewhere warns too, and says so", async () => {
		const { dialog, user } = await openEdited();
		await deleteElsewhere();
		await user.click(button(dialog, "Done"));
		const ask = await warning();
		expect(ask).toHaveTextContent("was deleted in another tab or on another device");
		await choose(user, ask, "Overwrite");
		await gone("dialog");
		await expectStored({ details: [], level: null, notes: "before, mine" });
	});

	it("M-24: the same edit made elsewhere doesn't warn", async () => {
		const { dialog, user } = await open();
		await user.type(notes(), "!");
		await changeElsewhere({ notes: "before!" });
		await pressDone(user, dialog);
		noWarning();
		await expectStored({ ...SEED, notes: "before!" });
	});

	it.each(["Overwrite", "Use the newer one"])(
		"M-24: %s ignores the second tap of a double tap that opened the warning",
		async (name) => {
			const { dialog, user } = await openEdited();
			await changeElsewhere({ notes: "theirs" });
			await user.click(levelButton(dialog, "Light"));
			const ask = await warning();
			vi.advanceTimersByTime(GUARD_MS - 1);
			await user.click(button(ask, name));
			expect(await warning()).toBe(ask);
			vi.advanceTimersByTime(1);
			await user.click(button(ask, name));
			await gone("dialog");
		}
	);

	// jsdom has no `inert`: that the keyboard can't reach the modal is tested in test/e2e/entries.spec.js
	it("M-24, A-8: the modal is inert under the warning; a held Escape cancels only that", async () => {
		const { dialog, user } = await openEdited();
		await changeElsewhere({ notes: "theirs" });
		await user.click(button(dialog, "Done"));
		const ask = await warning();
		expect(dialog.closest("[inert]")).not.toBeNull();
		expect(ask.closest("[inert]")).toBeNull();
		await user.keyboard("{Escape>3/}");
		await gone("alertdialog");
		expect(modal()).toBe(dialog);
		expect(dialog.closest("[inert]")).toBeNull();
		expect(notes()).toHaveValue("before, mine");
	});

	it("M-24: in the background nothing asks; the warning comes when the user is back", async () => {
		const { user } = await openEdited();
		await changeElsewhere({ notes: "theirs" });
		await user.type(notes(), "!");
		const hidden = vi.spyOn(globalThis.document, "hidden", "get").mockReturnValue(true);
		act(() => void fireEvent(globalThis.document, new globalThis.Event("visibilitychange")));
		await settleIo();
		noWarning();
		expect(notes()).toHaveValue("before, mine!");
		await expectStored({ ...SEED, notes: "theirs" });
		hidden.mockRestore();
		act(() => void fireEvent(globalThis.document, new globalThis.Event("visibilitychange")));
		expect(await warning()).toBeVisible();
	});
});

describe("Edits that a warning or a failure leaves behind", () => {
	it("M-24, M-30: Cancel in the warning about the lines doesn't keep the notes from being stored", async () => {
		const { dialog, user } = await open();
		const release = await holdWrites(() =>
			seedEntry(NOW, SQUATS.id, { ...SEED, details: [THEIR_LINE] })
		);
		await user.click(within(lineItems(dialog)[0]).getByRole("checkbox", { name: "Done" }));
		await user.type(notes(), ", mine");
		await release();
		const asked = await warning();
		await user.click(button(asked, "Cancel"));
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).notes).toBe("before, mine"));
		noWarning();
		await expectStored({ ...SEED, details: [THEIR_LINE], notes: "before, mine" });
	});

	it("M-28, M-30: Close without saving offers no Undo over a change from elsewhere", async () => {
		const { dialog, user } = await open();
		const recover = failWrites();
		await user.type(notes(), ", mine");
		await user.click(within(lineItems(dialog)[0]).getByRole("checkbox", { name: "Done" }));
		await screen.findByRole("alert");
		recover();
		await changeElsewhere({ notes: "theirs" });
		await settleIo();
		failWrites();
		await user.click(button(dialog, "Done"));
		const question = await screen.findByRole("alertdialog", {
			name: "Your last edits aren't saved",
		});
		await user.click(button(question, "Close without saving"));
		await gone("dialog");
		expect(toast()).toBeNull();
		await expectStored({ ...SEED, notes: "theirs" });
	});
});

describe("A deletion and its Undo (M-17)", () => {
	it("M-17: Clear deletes a changed entry as it is now, which Undo restores", async () => {
		const { container, user } = await setupTracker([[NOW, SQUATS.id, SEED]]);
		await seedEntry(NOW, SQUATS.id, { level: MEDIUM_LEVEL, notes: "theirs" });
		await clearCell(user, container, NOW, ROW.squats);
		expect(await screen.findByRole("status")).toHaveTextContent(
			"Deleted squats, Thu Dec 10 2026: a done level and notes." // no line: that was the old version
		);
		await expectStored(null);
		await undo(user);
		await expectStored({ level: MEDIUM_LEVEL, notes: "theirs" });
	});

	it("M-17: #219: Clear of an entry that is already gone writes nothing and shows no toast", async () => {
		const { container, user } = await setupTracker([[NOW, SQUATS.id, SEED]]);
		await user.click(cellButton(container, NOW, ROW.squats));
		await settleIo(); // the bar has read the entry
		const release = await holdWrites(() => saveEntry(dayDate(NOW), SQUATS.id, null));
		const writes = countEntryWrites();
		await clearCell(user, container, NOW, ROW.squats);
		await release();
		await settleIo();
		expect(toast()).toBeNull();
		expect(writes).toHaveLength(0);
	});

	const theirs = { ...SEED, notes: "theirs" };
	it.each([
		["an entry saved there", () => changeElsewhere(theirs), theirs],
		[
			"an entry saved and deleted there",
			async () => {
				await changeElsewhere(theirs);
				await deleteElsewhere();
			},
			null,
		],
	])(
		"M-17: #219: Undo restores nothing over %s, and the toast says so",
		async (_, change, left) => {
			const { container, user } = await setupTracker([[NOW, SQUATS.id, SEED]]);
			await clearCell(user, container, NOW, ROW.squats);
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

	it("M-17, M-28: the toast that says so stays for another 10 seconds, also after the modal emptied an entry", async () => {
		const { container, user } = await setupTracker([[NOW, SQUATS.id, { notes: "before" }]]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.clear(notes());
		// Only the clock and the timeouts are faked (the fake IndexedDB needs the rest); time still advances by itself
		vi.useRealTimers();
		vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(TODAY);
		await pressDone(user, dialog);
		const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
		await changeElsewhere({ notes: "theirs" });
		await user.click(button(toast(), "Undo"));
		await waitFor(() => expect(toast()).toHaveTextContent("Undo restored nothing"));
		await expectStored({ ...SEED, notes: "theirs" });
		expect(toast()).not.toHaveTextContent("Ctrl+Z"); // nothing is left to undo (#416)
		const isLeftToBrowser = fireEvent.keyDown(globalThis.document.body, {
			key: "z",
			ctrlKey: true,
		});
		expect(isLeftToBrowser).toBe(true);
		await user.hover(cellButton(container, NOW, ROW.squats));
		act(() => cellButton(container, NOW, ROW.squats).focus()); // jsdom takes a click for the keyboard
		await wait(8000);
		expect(toast()).toHaveTextContent("Undo restored nothing");
		await wait(3000);
		expect(toast()).toBeNull();
	});
});
