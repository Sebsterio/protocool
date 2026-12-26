// What the presses on a cell do that can be set (spec: tracker.md, T-19 to T-22; the settings themselves: settings.test.jsx).
import { saveAppearance } from "@/data/appearance.ts";
import { db } from "@/data/db.ts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	FUTURE,
	MEDIUM_LEVEL,
	NOW,
	PAST,
	ROW,
	SQUATS,
	STRETCH,
	cellButton,
	clearCell,
	entryRecords,
	fixToday,
	line,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";
import { failWrites, holdWrites } from "./writes.js";

fixToday();
const DEFAULTS = { secondPress: "deselect", longPress: "edit", longPressSelected: "edit" };
beforeEach(() => saveAppearance({ cellHeight: 3, ...DEFAULTS }));
afterEach(() => vi.useRealTimers());

const VALUES = { "m-sets": 3, "m-reps": 10, "m-kg": 20 };
const LOG = line(VALUES);
const PLAN = line(VALUES, false);
const PLANNED = { ...MEDIUM_LEVEL, done: false };
const NAME = "squats, Thu Dec 10 2026";

const undo = () => screen.findByRole("button", { name: "Undo" });
const noDialog = () => expect(screen.queryByRole("dialog")).toBeNull();
const expectSelected = (cell) =>
	expect([...globalThis.document.querySelectorAll(".pill--selected")]).toEqual(cell ? [cell] : []);
/** Touches the cell for `ms`; `during` runs while the finger is down. */
const hold = (cell, ms = 375, during = () => {}) => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	fireEvent.pointerDown(cell, { isPrimary: true, button: 0, pointerType: "touch" });
	during();
	act(() => vi.advanceTimersByTime(ms));
	vi.useRealTimers();
	fixClock();
	fireEvent.pointerUp(cell, { isPrimary: true });
	fireEvent.click(cell, { detail: 1 });
};
const fixClock = () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date(2026, 11, 10, 12));
};
const setup = async (entries = [], presses = {}) => {
	saveAppearance(presses);
	const tracker = await setupTracker(entries);
	return { ...tracker, cell: cellButton(tracker.container, NOW, ROW.squats) };
};

describe("Which press runs which function", () => {
	it("T-19, T-14: by default a long press on another cell opens it, and doesn't also select it", async () => {
		const { container, user, cell } = await setup();
		const other = cellButton(container, NOW, ROW.stretch);
		await user.click(other);
		hold(cell);
		const dialog = await screen.findByRole("dialog");
		expect(dialog).toHaveTextContent("squats");
		expectSelected(other);
		// T-22: after Edit the selection ends when the modal closes
		await user.click(within(dialog).getByRole("button", { name: "Done" }));
		expectSelected(null);
		expect(cell).toHaveFocus();
	});

	it("T-19: by default a long press on the selected cell opens it", async () => {
		const { user, cell } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
		await user.click(cell);
		hold(cell);
		expect(await screen.findByRole("dialog")).toHaveTextContent("squats");
		expect((await stored(NOW, SQUATS.id)).details).toEqual([PLAN]);
	});

	it("T-19, T-20: a long press on the selected cell set to Done next ticks its next line", async () => {
		const { user, cell } = await setup([[NOW, SQUATS.id, { details: [LOG, PLAN, PLAN] }]], {
			longPressSelected: "doneNext",
		});
		await user.click(cell);
		hold(cell);
		expect(await screen.findByText(`Ticked a line, 2 of 3 done: ${NAME}.`)).toBeVisible();
		expect((await stored(NOW, SQUATS.id)).details).toEqual([LOG, LOG, PLAN]);
		expectSelected(cell);
	});

	it("T-14: a shorter press, or one that moves, isn't long", async () => {
		const { container, cell } = await setup();
		hold(cell, 374);
		expectSelected(cell);
		const other = cellButton(container, NOW, ROW.stretch);
		hold(other, 600, () => fireEvent.pointerMove(other, { clientX: 0, clientY: 11 }));
		hold(other, 600, () => fireEvent.pointerCancel(other));
		await settleIo();
		noDialog();
	});

	it("T-19: Shift+Enter is a long press, also when it is held", async () => {
		const { user, cell } = await setup([[NOW, SQUATS.id, { details: [PLAN, PLAN, PLAN] }]], {
			longPressSelected: "doneNext",
		});
		await user.click(cell);
		await user.keyboard("{Shift>}{Enter>3/}{/Shift}");
		await undo();
		await settleIo();
		expect((await stored(NOW, SQUATS.id)).details).toEqual([LOG, PLAN, PLAN]);
		expectSelected(cell);
		await user.keyboard("{Escape}{Shift>}{Enter}{/Shift}");
		expect(await screen.findByRole("dialog")).toHaveTextContent("squats");
	});

	it("T-14, T-19: the press on the selected cell runs its function, after it has left the bar's Level", async () => {
		const { user, cell } = await setup([], { secondPress: "edit" });
		await user.click(cell);
		await user.click(await screen.findByRole("button", { name: "Level" }));
		await user.click(cell);
		await settleIo();
		noDialog();
		expect(screen.getByRole("button", { name: "Level" })).toBeVisible();
		await user.click(cell);
		expect(await screen.findByRole("dialog")).toHaveTextContent("squats");
	});

	it("T-19: a press that does nothing leaves everything as it is", async () => {
		const nothing = { secondPress: "nothing", longPress: "nothing", longPressSelected: "nothing" };
		const { user, cell } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]], nothing);
		const before = await entryRecords();
		hold(cell);
		expectSelected(null);
		await user.click(cell);
		await user.click(cell);
		hold(cell);
		await settleIo();
		expectSelected(cell);
		expect(await entryRecords()).toEqual(before);
		expect(screen.queryByRole("status")).toBeNull();
	});

	it.each([["duplicate"], ["move"]])(
		"T-22, D-7: %s by a long press ends the selection and starts the pick",
		async (longPress) => {
			const { container, user, cell } = await setup([[NOW, SQUATS.id, { details: [LOG] }]], {
				longPress,
			});
			await user.click(cellButton(container, NOW, ROW.stretch));
			hold(cell);
			expect(await screen.findByText(/^Pick a day to/)).toBeVisible();
			expectSelected(null);
			await user.click(cellButton(container, PAST, ROW.squats));
			await undo();
			expect((await stored(PAST, SQUATS.id)).details).toEqual([LOG]);
			expect(!!(await stored(NOW, SQUATS.id))).toBe(longPress === "duplicate");
		}
	);

	it.each([["duplicate"], ["move"]])(
		"T-22: %s has nothing to do on an empty cell, and says so",
		async (longPress) => {
			const { cell } = await setup([], { longPress });
			hold(cell);
			expect(await screen.findByText(`Nothing to ${longPress}: ${NAME}.`)).toBeVisible();
			expect(screen.queryByText(/^Pick a day/)).toBeNull();
		}
	);
});

describe("What the functions write", () => {
	const DAYS = { [PAST]: "Wed Dec 09 2026", [NOW]: "Thu Dec 10 2026", [FUTURE]: "Fri Dec 11 2026" };
	it.each([
		["doneNext", { details: [PLAN, PLAN], level: PLANNED }, { details: [LOG, PLAN] }],
		[
			"doneAll",
			{ details: [PLAN, PLAN], level: PLANNED },
			{ details: [LOG, LOG], level: MEDIUM_LEVEL },
		],
		[
			"doneAll",
			{ details: [PLAN], level: null },
			{ details: [LOG], level: { intensity: 0, recovery: 0, done: true } },
		],
		["cycleLevel", { details: [PLAN], level: PLANNED }, { level: MEDIUM_LEVEL }],
	])("T-20 to T-22: %s, and its Undo", async (longPress, before, change) => {
		const { user, seeded, cell } = await setup([[NOW, SQUATS.id, { ...before, notes: "x" }]], {
			longPress,
		});
		hold(cell);
		const button = await undo();
		expect(await stored(NOW, SQUATS.id)).toEqual({ ...seeded[0], ...change });
		expectSelected(null);
		await user.click(button);
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]));
	});

	it("T-22: Undo takes back only the last change", async () => {
		const { user, cell } = await setup([[NOW, SQUATS.id, { details: [PLAN, PLAN] }]], {
			longPress: "doneNext",
		});
		hold(cell);
		await screen.findByText(/1 of 2 done/);
		hold(cell);
		await screen.findByText(/2 of 2 done/);
		await user.click(await undo());
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).details).toEqual([LOG, PLAN]));
	});

	it.each([
		["doneNext", NOW, null, "No line to tick"],
		["doneNext", NOW, { details: [LOG], level: PLANNED }, "No line to tick"],
		["doneNext", FUTURE, { details: [PLAN] }, "No line to tick"],
		["doneAll", NOW, { details: [LOG], level: MEDIUM_LEVEL }, "Nothing to set to done"],
		["doneAll", NOW, { notes: "x" }, "Nothing to set to done"],
		["doneAll", FUTURE, { details: [PLAN] }, "Nothing to set to done"],
	])(
		"T-22: %s with nothing to do writes nothing: day %i, %j",
		async (longPress, day, entry, text) => {
			const { container } = await setup(entry ? [[day, SQUATS.id, entry]] : [], { longPress });
			const before = await entryRecords();
			hold(cellButton(container, day, ROW.squats));
			expect(await screen.findByText(`${text}: squats, ${DAYS[day]}.`)).toBeVisible();
			expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
			expect(await entryRecords()).toEqual(before);
		}
	);

	it("T-21: Cycle level says which level it set, and clears it after the last one", async () => {
		const { container } = await setup([], { longPress: "cycleLevel" });
		const today = cellButton(container, NOW, ROW.stretch);
		hold(today);
		expect(await screen.findByText("Set Easy to done: stretch, Thu Dec 10 2026.")).toBeVisible();
		hold(today);
		expect(await screen.findByText("Cleared the level: stretch, Thu Dec 10 2026.")).toBeVisible();
		expect(await stored(NOW, STRETCH.id)).toBeFalsy();
		hold(cellButton(container, FUTURE, ROW.stretch));
		expect(await screen.findByText("Set Easy to planned: stretch, Fri Dec 11 2026.")).toBeVisible();
	});

	it("T-21, T-22: Cycle level has nothing to do for a target without levels", async () => {
		const { container } = await setup([], { longPress: "cycleLevel" });
		hold(cellButton(container, NOW, ROW.plain));
		expect(await screen.findByText("No level to change: plain, Thu Dec 10 2026.")).toBeVisible();
	});

	it("T-22, M-17: a toast that nothing was done leaves one with Undo alone", async () => {
		const { container, user, seeded, cell } = await setup(
			[[NOW, STRETCH.id, { notes: "deleted" }]],
			{ longPress: "doneNext" }
		);
		await clearCell(user, container, NOW, ROW.stretch);
		await undo();
		hold(cell);
		await settleIo();
		await user.click(await undo());
		await waitFor(async () => expect(await stored(NOW, STRETCH.id)).toEqual(seeded[0]));
	});

	it("M-17: no function runs while Undo is written, so a failed Undo keeps its toast", async () => {
		const { container, user, cell } = await setup(
			[
				[NOW, SQUATS.id, { details: [PLAN] }],
				[NOW, STRETCH.id, { notes: "deleted" }],
			],
			{ longPress: "doneNext" }
		);
		await clearCell(user, container, NOW, ROW.stretch);
		const button = await undo();
		const release = await holdWrites();
		const recover = failWrites();
		await user.click(button);
		hold(cell);
		await release();
		await screen.findByText("disk full");
		recover();
		expect((await stored(NOW, SQUATS.id)).details).toEqual([PLAN]);
		await user.click(await undo());
		await waitFor(async () => expect(await stored(NOW, STRETCH.id)).toBeTruthy());
	});

	it("T-14, T-20: a long press that starts during a write counts once the write has ended", async () => {
		const { user, cell } = await setup([[NOW, SQUATS.id, { details: [PLAN, PLAN] }]], {
			longPressSelected: "doneNext",
		});
		await user.click(cell);
		const release = await holdWrites();
		hold(cell);
		fireEvent.pointerDown(cell, { isPrimary: true, button: 0, pointerType: "touch" });
		await release();
		expect(await screen.findByText(`Ticked a line, 2 of 2 done: ${NAME}.`)).toBeVisible();
		fireEvent.pointerUp(cell, { isPrimary: true });
		fireEvent.click(cell, { detail: 1 });
		expect((await stored(NOW, SQUATS.id)).details).toEqual([LOG, LOG]);
		expectSelected(cell);
	});

	it("ADR 0034: a failed write shows the alert and changes nothing", async () => {
		const { seeded, cell } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]], {
			longPress: "doneNext",
		});
		vi.spyOn(db.entries, "put").mockRejectedValue(new Error("The disk is full"));
		hold(cell);
		expect(await screen.findByText("The disk is full")).toBeVisible();
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
	});
});
