// The Entry modal stores every edit by itself (spec: tracker.md, M-20, M-28, M-30). What it does when the entry changes
// elsewhere: entry-changed.test.jsx; when a write fails on closing: await-commit.test.jsx.
import { readAppearance, resetAppearance, saveAppearance } from "@/data/appearance.ts";
import { db } from "@/data/db.ts";
import { holdGeneration, readDevice } from "@/data/device.ts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { TYPING_MS } from "@/containers/entry-modal/use-entry-draft";

import { flushIo } from "../unit/support/async.ts";

import {
	FUTURE,
	MEDIUM_LEVEL,
	NOW,
	ROW,
	SQUATS,
	SQUATS_LINE,
	TODAY,
	dayDate,
	fixToday,
	levelButton,
	line,
	lineItems,
	openCell,
	pressDone,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";
import { countEntryWrites, failWrites, holdWrites } from "./writes.js";

fixToday();

const SEED = { details: [SQUATS_LINE], level: MEDIUM_LEVEL, notes: "before" };
const button = (scope, name) => within(scope).getByRole("button", { name });
const notesOf = (dialog) => within(dialog).getByRole("textbox", { name: "Notes" });
const field = (dialog, name, i = 0) =>
	within(lineItems(dialog)[i]).getByRole("spinbutton", { name });
const saved = (dialog) =>
	within(dialog).getByText("Saved", { selector: ".entry-saved" }).dataset.shown === "true";
const toast = () => screen.queryByRole("status");
const undo = async (user) => {
	await user.click(button(toast(), "Undo"));
	await waitFor(() => expect(toast()).toBeNull());
};
const now = () => stored(NOW, SQUATS.id);
const pressUndoKey = (user) => user.keyboard("{Control>}z{/Control}");

const open = async (seed = SEED, { timers = false } = {}) => {
	const setup = await setupTracker(seed ? [[NOW, SQUATS.id, seed]] : []);
	holdGeneration((await readDevice()).generation); // as DeviceBoundary does
	onTestFinished(() => holdGeneration(undefined));
	const dialog = await openCell(setup.user, setup.container, NOW, ROW.squats);
	if (timers) {
		// Only the clock and the timeouts are faked (the fake IndexedDB needs the rest)
		vi.useRealTimers();
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(TODAY);
	}
	return { ...setup, dialog };
};

describe("When an edit is stored (M-30)", () => {
	it.each([
		["a tick", (d) => within(lineItems(d)[0]).getByRole("checkbox", { name: "Done" }), [false]],
		["a new line", (d) => button(d, "Add plan"), [true, false]],
		["a removed line", (d) => button(d, "Remove line 1"), []],
	])("M-30: %s is stored at once, and the modal stays usable", async (_, control, done) => {
		const { dialog, user } = await open();
		const release = await holdWrites();
		await user.click(control(dialog));
		expect(notesOf(dialog)).toBeEnabled(); // storing never blocks
		await release();
		await waitFor(async () => expect((await now()).details.map((l) => l.done)).toEqual(done));
		expect(screen.getByRole("dialog")).toBe(dialog);
	});

	it("M-30: typed text is stored one second after the last key, in one write", async () => {
		const { dialog } = await open(SEED, { timers: true });
		const writes = countEntryWrites();
		const type = (input, value) => fireEvent.change(input, { target: { value } });
		const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
		type(notesOf(dialog), "a");
		await wait(TYPING_MS - 1);
		type(notesOf(dialog), "ab");
		type(field(dialog, "sets"), "4");
		await wait(TYPING_MS - 1);
		expect(writes).toHaveLength(0);
		await wait(1);
		await settleIo();
		expect(writes).toHaveLength(1);
		expect(await now()).toMatchObject({
			notes: "ab",
			details: [line({ "m-sets": 4, "m-reps": 10, "m-kg": 20 })],
		});
	});

	it("M-30: leaving a field stores it", async () => {
		const { dialog, user } = await open();
		await user.clear(field(dialog, "sets"));
		await user.type(field(dialog, "sets"), "7");
		await user.tab();
		await waitFor(async () => expect((await now()).details[0].values["m-sets"]).toBe(7));
	});

	it.each([
		["visibilitychange", () => globalThis.document],
		["pagehide", () => globalThis.window],
	])("M-30: %s stores what was typed", async (event, target) => {
		const { dialog, user } = await open();
		await user.type(notesOf(dialog), "!");
		if (event === "visibilitychange")
			vi.spyOn(globalThis.document, "hidden", "get").mockReturnValue(true);
		fireEvent(target(), new globalThis.Event(event));
		await waitFor(async () => expect((await now()).notes).toBe("before!"));
		vi.restoreAllMocks();
	});

	const keptItems = () =>
		Object.keys(localStorage)
			.filter((key) => key.startsWith("unsaved-entry:"))
			.map((key) => JSON.parse(localStorage.getItem(key)));
	const goAway = () => fireEvent(globalThis.window, new globalThis.Event("pagehide"));

	it("#437: a page that goes away during a write keeps what that write leaves as a version, too", async () => {
		const { dialog, user } = await open();
		const release = await holdWrites();
		await user.type(notesOf(dialog), "1");
		await user.tab(); // this write waits
		await act(flushIo);
		await user.type(notesOf(dialog), "2");
		goAway();
		expect(keptItems()).toMatchObject([
			{ edits: { notes: "before12" }, expected: [{ notes: "before" }, { notes: "before1" }] },
		]);
		await release();
		await waitFor(async () => expect((await now()).notes).toBe("before12"));
	});

	it("#437: keeps only what isn't stored, and forgets it when the page comes back", async () => {
		const { dialog, user } = await open();
		await user.click(button(dialog, "Add log"));
		await waitFor(() => expect(saved(dialog)).toBe(true));
		await holdWrites();
		await user.type(notesOf(dialog), "!");
		goAway();
		expect(keptItems().map(({ edits }) => edits)).toEqual([{ notes: "before!" }]);
		fireEvent(globalThis.window, new globalThis.Event("pageshow"));
		expect(keptItems()).toEqual([]);
	});

	it("#437, M-30: Close without saving keeps nothing for the next start", async () => {
		const { dialog, user } = await open();
		failWrites();
		await user.type(notesOf(dialog), "!");
		await user.click(button(dialog, "Done"));
		const failed = await screen.findByRole("alertdialog");
		await user.click(button(failed, "Close without saving"));
		goAway();
		expect(keptItems()).toEqual([]);
	});

	it("#437: a page that goes away keeps what the database can't store in time, until it is stored", async () => {
		const { dialog, user } = await open();
		const kept = () => Object.keys(localStorage).filter((key) => key.startsWith("unsaved-entry:"));
		const [{ hlc }] = await db.entries.toArray();
		const release = await holdWrites();
		await user.type(notesOf(dialog), "!");
		expect(kept()).toEqual([]);
		fireEvent(globalThis.window, new globalThis.Event("pagehide"));
		expect(kept()).toHaveLength(1);
		expect(JSON.parse(localStorage.getItem(kept()[0]))).toMatchObject({
			date: dayDate(NOW),
			targetId: SQUATS.id,
			edits: { notes: "before!" },
			expected: [{ notes: "before" }],
			seen: hlc,
		});
		await release();
		await waitFor(() => expect(kept()).toEqual([])); // the page lived on, and stored it itself
		expect((await now()).notes).toBe("before!");
	});

	it("#437: a page that goes away with everything stored keeps nothing", async () => {
		const { dialog, user } = await open();
		await user.type(notesOf(dialog), "!");
		await user.tab();
		await waitFor(() => expect(saved(dialog)).toBe(true));
		fireEvent(globalThis.window, new globalThis.Event("pagehide"));
		expect(Object.keys(localStorage)).toEqual([]);
	});

	it("M-30: Custom's inputs are stored only by Custom or closing", async () => {
		const { dialog, user } = await open();
		const writes = countEntryWrites();
		await user.click(button(dialog, "Custom"));
		await user.type(within(dialog).getByRole("spinbutton", { name: "Intensity" }), "{Backspace}8");
		await user.tab();
		await settleIo();
		expect(writes).toHaveLength(0);
		await user.click(button(dialog, "Add log"));
		await waitFor(() => expect(writes).toHaveLength(1));
		await settleIo();
		expect(saved(dialog)).toBe(false); // the custom level isn't (M-20)
		await pressDone(user, dialog);
		expect((await now()).level).toEqual({ intensity: 8, recovery: 1, done: true });
	});

	it("M-30: an edit that was taken back isn't written", async () => {
		const { dialog, user } = await open();
		const writes = countEntryWrites();
		await user.type(notesOf(dialog), "x{Backspace}");
		await pressDone(user, dialog);
		expect(writes).toHaveLength(0);
		expect(toast()).toBeNull();
	});

	it("M-30, M-20: a failed write says so and keeps the edits; the next edit tries again", async () => {
		const { dialog, user } = await open();
		const recover = failWrites();
		await user.click(button(dialog, "Add log"));
		expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
		expect(lineItems(dialog)).toHaveLength(2);
		expect(saved(dialog)).toBe(false);
		recover();
		await user.type(notesOf(dialog), "!");
		await user.tab();
		await waitFor(async () => expect(await now()).toMatchObject({ notes: "before!" }));
		expect((await now()).details).toHaveLength(2);
		expect(screen.queryByRole("alert")).toBeNull();
		await waitFor(() => expect(saved(dialog)).toBe(true));
	});
});

describe("Done and Saved (M-20)", () => {
	it("M-20: Saved shows once an edit is stored, goes while one waits, and is announced once", async () => {
		const { dialog, user } = await open();
		const live = dialog.querySelector(".entry-modal__footer [aria-live=polite]");
		expect(saved(dialog)).toBe(false);
		expect(live).toHaveTextContent("");
		await user.click(button(dialog, "Add log"));
		await waitFor(() => expect(saved(dialog)).toBe(true));
		expect(live).toHaveTextContent("Saved");
		await user.type(notesOf(dialog), "!");
		expect(saved(dialog)).toBe(false);
		expect(live).toHaveTextContent("Saved"); // unchanged, so not announced again
		await user.tab();
		await waitFor(() => expect(saved(dialog)).toBe(true));
	});

	it.each([
		["Escape", (user) => user.keyboard("{Escape}")],
		["a press outside", () => fireEvent.click(globalThis.document.querySelector(".modal__bg"))],
	])("M-20: %s stores what waits and closes, like Done", async (_, leave) => {
		const { dialog, user } = await open();
		await user.type(notesOf(dialog), "!");
		await leave(user);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect((await now()).notes).toBe("before!");
	});
});

describe("After closing (M-28)", () => {
	afterEach(() => resetAppearance());

	const editAndClose = async (setup) => {
		await setup.user.type(notesOf(setup.dialog), "!");
		await setup.user.click(button(setup.dialog, "Add log"));
		await setup.user.click(levelButton(setup.dialog, "Light"));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await settleIo();
	};

	it("M-28: a toast says that the entry was saved, and Undo takes all edits back", async () => {
		const setup = await open();
		await editAndClose(setup);
		expect(await now()).toMatchObject({ notes: "before!", level: { levelId: "l-light" } });
		expect(toast()).toHaveTextContent("Saved squats, Thu Dec 10.");
		await undo(setup.user);
		expect(await now()).toEqual(setup.seeded[0]);
	});

	it("M-28: Undo empties a cell that was empty", async () => {
		const { dialog, user } = await open(null);
		await user.type(notesOf(dialog), "new");
		await pressDone(user, dialog);
		await undo(user);
		expect(await now()).toBeFalsy();
	});

	it("M-28: closing without a change shows no toast", async () => {
		const { dialog, user } = await open();
		await pressDone(user, dialog);
		await settleIo();
		expect(toast()).toBeNull();
	});

	it("M-28, M-33, A-36: Don't show again hides this toast and the next ones, but Ctrl+Z still works", async () => {
		const setup = await open();
		const { container, user, seeded } = setup;
		await editAndClose(setup);
		await user.click(button(toast(), "Don't show again"));
		expect(toast()).toBeNull();
		expect(readAppearance().savedToast).toBe(false);
		await pressUndoKey(user);
		await waitFor(async () => expect(await now()).toEqual(seeded[0]));
		await user.click(button(toast(), "Dismiss"));

		await editAndClose({ user, dialog: await openCell(user, container, NOW, ROW.squats) });
		expect((await now()).notes).toBe("before!");
		expect(toast()).toBeNull();
		await pressUndoKey(user);
		await waitFor(async () => expect(await now()).toEqual(seeded[0]));
	});

	it("M-28, A-36: an emptied entry still shows its toast, without Don't show again", async () => {
		saveAppearance({ savedToast: false });
		const { dialog, user } = await open({ notes: "before" });
		await user.clear(notesOf(dialog));
		await pressDone(user, dialog);
		expect(toast()).toHaveTextContent("Deleted squats");
		expect(within(toast()).queryByRole("button", { name: "Don't show again" })).toBeNull();
	});

	it("M-28, M-21: a toast says that the entry was emptied, and Undo brings it back as it was", async () => {
		const old = { details: [line({ "m-sets": 3, "m-old": 7 })], notes: "kept" };
		const { dialog, user, seeded } = await open(old);
		// Two edits, each stored by itself: Undo takes both back
		await user.click(button(dialog, "Remove line 1"));
		await waitFor(async () => expect((await now()).details).toEqual([]));
		await user.clear(notesOf(dialog));
		await pressDone(user, dialog);
		expect(toast()).toHaveTextContent("Deleted squats, Thu Dec 10 2026: 1 line and notes.");
		await undo(user);
		expect(await now()).toEqual(seeded[0]);
	});

	it("M-28: an entry that was new and is empty again shows no toast", async () => {
		const { dialog, user } = await open(null);
		await user.click(button(dialog, "Add log"));
		await waitFor(async () => expect((await now()).details).toHaveLength(1));
		await user.click(button(dialog, "Remove line 1"));
		await pressDone(user, dialog);
		expect(await now()).toBeFalsy();
		expect(toast()).toBeNull();
	});

	it("M-28, A-36: without the Saved toast, another cell's toast stays", async () => {
		saveAppearance({ savedToast: false });
		const { container, dialog, user } = await open({ notes: "before" });
		await user.clear(notesOf(dialog));
		await pressDone(user, dialog);
		const other = await openCell(user, container, FUTURE, ROW.squats);
		await user.type(notesOf(other), "new");
		await pressDone(user, other);
		expect(toast()).toHaveTextContent("Deleted squats, Thu Dec 10 2026: notes.");
	});
});
