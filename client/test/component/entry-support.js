// Shared helpers of the acceptance tests for the entry model (#160): a fixed "today", a protocol with the target shapes
// the tests need (ADR 0032 shapes: sources, hidden, metric defaults), entries seeded in the new record shape, and
// finders for the tracker's cells. Written before the code (#161, #162, #163), to the shapes and accessible names of
// #160's brief.
import { db } from "@/data/db.ts";
import { listSavedProtocols } from "@/data/protocols.ts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, vi } from "vitest";

import Tracker from "@/containers/tracker";
import { toLocalDate } from "@/utils/date";

import { flushIo } from "../unit/support/async.ts";
import { getEntry, saveEntry } from "../unit/support/entries.ts";

import { renderAt } from "./render.jsx";
import { startGuest, withProtocol } from "./seed.js";

/** The fixed "today" of these tests: Thursday 2026-12-10, noon, local time. */
export const TODAY = new Date(2026, 11, 10, 12, 0, 0);

/**
 * Freezes the system time (only the clock, not the timers) at TODAY for every test of the calling file; `also` names more
 * to freeze with it.
 */
export const fixToday = ({ also = [] } = {}) => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date", ...also] });
		vi.setSystemTime(TODAY);
	});
	afterEach(() => vi.useRealTimers());
};

/** Touches a button for `ms`; `during` runs while the finger is down. For files that use `fixToday`. */
export const hold = (button, ms = 375, during = () => {}) => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	fireEvent.pointerDown(button, { isPrimary: true, button: 0, pointerType: "touch" });
	during();
	act(() => vi.advanceTimersByTime(ms));
	vi.useRealTimers();
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(TODAY);
	fireEvent.pointerUp(button, { isPrimary: true });
	fireEvent.click(button, { detail: 1 });
};

/** The local date `offset` days from today: `YYYY-MM-DD`. The test tracker renders yesterday, today and tomorrow. */
export const dayDate = (offset) => {
	const date = new Date(TODAY);
	date.setDate(date.getDate() + offset);
	return toLocalDate(date);
};
export const PAST = -1;
export const NOW = 0;
export const FUTURE = 1;

/** Lets queued IndexedDB work run (event-loop turns, not time), for checks that something did NOT happen. */
export const settleIo = () => act(() => flushIo());

// Builders (ADR 0032)
export const lvl = (id, label, intensity, recovery) => ({ id, label, intensity, recovery });
export const num = (id, label, def) => ({ id, label, type: "number", default: def });
export const box = (id, label, def = false) => ({ id, label, type: "checkbox", default: def });
// Target ids are UUIDs (or the starter's fixed ids); level and metric ids are free-form
const uuid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
export const target = (id, name, extra = {}) => ({
	id,
	name,
	icon: "arms",
	levels: [],
	metrics: [],
	...extra,
});

export const LIGHT = lvl("l-light", "Light", 1, 0);
export const MEDIUM = lvl("l-med", "Medium", 2, 1);
export const HARD = lvl("l-hard", "Hard", 3, 2);

// Three number metrics and three levels, with a description
export const SQUATS = target(uuid(1), "squats", {
	description: "Barbell back squats",
	levels: [LIGHT, MEDIUM, HARD],
	metrics: [num("m-sets", "sets", 3), num("m-reps", "reps", 10), num("m-kg", "kg", 20)],
});
// A number and a checkbox, one level, no description
export const STRETCH = target(uuid(3), "stretch", {
	icon: "core",
	levels: [lvl("l-easy", "Easy", 1, 0)],
	metrics: [num("m-mins", "mins", 5), box("m-warm", "warm", false)],
});
// Levels and no metrics: no Details section
export const YOGA = target(uuid(4), "yoga", {
	icon: "cardio",
	levels: [lvl("l-calm", "Calm", 1, 0), lvl("l-flow", "Flow", 2, 1)],
});
// A metric and no levels: only Custom
export const PLAIN = target(uuid(5), "plain", {
	icon: "chest",
	metrics: [num("m-reps", "reps", 10)],
});
// Two levels with the same intensity (M-21)
export const TWINS = target(uuid(6), "twins", {
	icon: "back",
	levels: [lvl("l-a", "Steady A", 2, 1), lvl("l-b", "Steady B", 2, 1)],
});
// Hidden (P-22): in the protocol, not in the tracker
export const SECRET = target(uuid(2), "secret", {
	icon: "chest",
	hidden: true,
	levels: [lvl("l-s", "Quiet", 1, 0)],
});

/** The protocol's targets in order; the hidden one sits second. */
export const TARGETS = [SQUATS, SECRET, STRETCH, YOGA, PLAIN, TWINS];
/** Row index in the tracker (hidden targets have no row). */
export const ROW = { squats: 0, stretch: 1, yoga: 2, plain: 3, twins: 4 };

/** A line of an entry's details: `done` true is a log, false a plan. */
export const line = (values, done = true) => ({ values, done });
/** A level snapshot of an entry (ADR 0032). */
export const entryLevel = (extra = {}) => ({ intensity: 2, recovery: 1, done: true, ...extra });
export const MEDIUM_LEVEL = entryLevel({ levelId: "l-med", intensity: 2, recovery: 1 });
export const SQUATS_LINE = line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 });

/** The entry record of `targetId` `offset` days from today. */
export const entryOf = (offset, targetId, extra = {}) => ({
	date: dayDate(offset),
	targetId,
	details: [],
	level: null,
	...extra,
});

export const seedEntry = async (offset, targetId, extra) => {
	const data = entryOf(offset, targetId, extra);
	await saveEntry(data.date, targetId, data);
	return data;
};

/** The saved entry, or a falsy value when there is none (no record or a tombstone). */
export const stored = (offset, targetId) => getEntry(dayDate(offset), targetId);

/** The entry records written to the local database, tombstones included. */
export const entryRecords = () => db.entries.toArray();
export const entryChanges = async () =>
	(await db.outbox.toArray()).filter((o) => o.type === "entry");

export const PROTOCOL_ID = "00000000-0000-4000-8000-0000000000a1";

/** The starter protocol, then `PROTOCOL_ID` as the current protocol. */
export const seedTracker = async (targets = TARGETS) => {
	await startGuest();
	await withProtocol(PROTOCOL_ID, { name: "Mine", sources: [], targets }, { current: true });
};

/**
 * Seeds the protocol and the entries given as `[offset, targetId, extra]`, renders the tracker and waits until it shows.
 * Returns the container, a user-event instance and the seeded entries.
 */
export const setupTracker = async (entries = [], targets = TARGETS) => {
	await seedTracker(targets);
	const seeded = [];
	for (const [offset, targetId, extra] of entries)
		seeded.push(await seedEntry(offset, targetId, extra));
	const { container } = await renderAt(Tracker, { url: "/" });
	await screen.findByText(targets.find((t) => !t.hidden).name);
	await settleIo();
	return { container, user: userEvent.setup({ delay: null }), seeded };
};

/**
 * Holds the next read of a single entry (a clicked cell's), which keeps the value it had when it was asked for. The
 * cell's target, which the app reads beside it, isn't held.
 * `release()` delivers it and `fail(message)` rejects it; both resolve once the app has handled the result.
 * `releaseUnrendered()` delivers it and resolves before React has rendered it.
 */
export const holdCellRead = () => {
	const read = db.entries.get.bind(db.entries);
	let settle;
	let row;
	let held;
	const gate = new Promise((resolve) => (settle = resolve));
	const readAndWait = async (id) => {
		row = read(id);
		await row;
		const error = await gate;
		if (error) throw error;
		return row;
	};
	vi.spyOn(db.entries, "get").mockImplementationOnce((id) => (held = readAndWait(id)));
	// The app asked for the target before this, so it has it by then
	const targetRead = () => listSavedProtocols();
	const deliver = (error) =>
		act(async () => {
			await targetRead();
			settle(error);
			// The database may still be reading. Once the held read is over, the app handles its result in microtasks, so
			// before the next task
			await Promise.allSettled([held]);
			await flushIo(1);
		});
	// Without `act`: the app's updates from the result are queued, but not rendered yet. Rendering takes a task, so
	// these microtasks only let the result reach the app
	const releaseUnrendered = async () => {
		await Promise.all([row, targetRead()]);
		settle();
		for (let i = 0; i < 30; i++) await Promise.resolve();
	};
	return {
		release: () => deliver(),
		fail: (message) => deliver(new Error(message)),
		releaseUnrendered,
	};
};

/**
 * Scrolls the tracker 8 days ahead, to the days 6 to 10 from today, while their entries never load: the grid draws
 * every cell there as empty. Returns the cell of `row` on day 8.
 */
export const AHEAD = 8;
export const scrollAhead = (container, row) => {
	vi.spyOn(db.entries, "where").mockReturnValue({
		between: () => ({ toArray: () => new Promise(() => {}) }),
	});
	// jsdom has no layout (every width is 0). The table's real width is 15 cells on either side of the 5 days, and this
	// position is 7.7 cells past the last of them. jsdom's window is a wide screen, where a cell has 146 px (T-23)
	const table = screen.getByRole("region", { name: "Tracker table" });
	Object.defineProperty(table, "scrollWidth", { value: 35 * 146, configurable: true });
	table.scrollLeft = 27.7 * 146;
	fireEvent.scroll(table);
	const column = container.querySelectorAll(".tracker-column:not(.tracker-column--side)")[2];
	return column.querySelectorAll(".tracker-column__cell")[row].querySelector(".pill");
};

/** The cell wrapper of the row `row` on the day `offset` from today (the tracker shows -2 to +2 here). */
export const cellWrapper = (container, offset, row) => {
	let column = container.querySelector(".tracker-column--today");
	for (let i = 0; i < Math.abs(offset); i++)
		column = offset > 0 ? column.nextElementSibling : column.previousElementSibling;
	return column.querySelectorAll(".tracker-column__cell")[row];
};
/** What the user clicks in a cell. */
export const cellButton = (container, offset, row) => {
	const wrapper = cellWrapper(container, offset, row);
	return wrapper.querySelector(".pill") ?? wrapper;
};

/** Edit in the quick bar of the selected cell. */
export const findEdit = async () => {
	const bar = await screen.findByRole("region", { name: /^Quick actions: / });
	return within(bar).getByRole("button", { name: "Edit" });
};

/** Selects the cell and presses Edit, which opens the Entry modal (Q-12). */
export const pressEdit = async (user, cell) => {
	if (!cell.matches(".pill--selected")) await user.click(cell);
	await user.click(await findEdit());
};

/** Selects the cell and presses Clear in the quick bar, which deletes its entry (Q-12, M-17). */
export const clearCell = async (user, container, offset, row) => {
	const cell = cellButton(container, offset, row);
	if (!cell.matches(".pill--selected")) await user.click(cell);
	const bar = await screen.findByRole("region", { name: /^Quick actions: / });
	const clear = within(bar).getByRole("button", { name: "Clear" });
	await waitFor(() => expect(clear).not.toHaveAttribute("aria-disabled", "true")); // the bar has read the entry
	await user.click(clear);
};

/** Presses Done, which stores the edits and closes the modal (M-20). */
export const pressDone = async (user, dialog) => {
	await user.click(within(dialog).getByRole("button", { name: "Done" }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

/** Opens the cell and returns the Entry modal's element. */
export const openCell = async (user, container, offset, row) => {
	await pressEdit(user, cellButton(container, offset, row));
	return screen.findByRole("dialog");
};

/** The button of a level in the Level group (named by its label, which may be followed by its recovery). */
export const levelButton = (dialog, label) =>
	within(within(dialog).getByRole("group", { name: "Level" })).getByRole("button", {
		name: (name) => name === label || name.startsWith(`${label} `),
	});

export const lineItems = (dialog) =>
	within(within(dialog).getByRole("list", { name: "Details" })).getAllByRole("listitem");
