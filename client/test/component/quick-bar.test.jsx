// The tracker's quick bar (spec: tracker.md, Q-6 to Q-14). Its layout: test/e2e/quick-bar.spec.js.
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
	YOGA,
	cellButton,
	entryLevel,
	entryRecords,
	fixToday,
	hold,
	holdCellRead,
	line,
	seedEntry,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";
import { holdWrites } from "./writes.js";

fixToday();
beforeEach(() => {
	saveAppearance({ cellHeight: 3 });
	// Each look at the clock comes a second after the last one, so that no press counts as a double press
	let now = 0;
	vi.spyOn(performance, "now").mockImplementation(() => (now += 1000));
});
afterEach(() => vi.restoreAllMocks());

const VALUES = { "m-sets": 3, "m-reps": 10, "m-kg": 20 };
const PLAN = line(VALUES, false);
const LOG = line(VALUES, true);

const bar = () => screen.queryByRole("region", { name: /^Quick actions: / });
const button = (name) => within(bar()).getByRole("button", { name });
/** Its name depends on the day (Q-9). */
const INPUT = /^(Log|Plan|Log\/Plan)$/;
const isDisabled = (name) => button(name).getAttribute("aria-disabled") === "true";
/** Done takes no press while the entry that the bar has read has nothing left to do. */
const pressDone = async (user) => {
	await waitFor(() => expect(isDisabled("Done")).toBe(false));
	await user.click(button("Done"));
};
const select = async (user, container, offset, row) => {
	await user.click(cellButton(container, offset, row));
	await settleIo();
};
const setup = async (entries, offset = NOW, row = ROW.squats) => {
	const tracker = await setupTracker(entries);
	await select(tracker.user, tracker.container, offset, row);
	return tracker;
};

describe("The quick bar", () => {
	it("Q-6, T-18: shows while a cell is selected, is named for it and has its actions", async () => {
		const { container, user } = await setupTracker();
		expect(bar()).toBeNull();
		await select(user, container, NOW, ROW.squats);
		expect(bar()).toHaveAccessibleName("Quick actions: squats, Thu Dec 10 2026");
		expect(
			within(bar())
				.getAllByRole("button")
				.map((b) => b.textContent)
		).toEqual(["Clear", "Move", "Duplicate", "Edit", "Note", "Level", "Log/Plan", "Done", "Close"]);
		await select(user, container, FUTURE, ROW.yoga);
		expect(bar()).toHaveAccessibleName("Quick actions: yoga, Fri Dec 11 2026");
		await user.keyboard("{Escape}");
		expect(bar()).toBeNull();
	});

	it("T-15: the bar stays while the selection moves, shows the next cell and drops what was typed", async () => {
		const { user, seeded } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
		const before = bar();
		await user.click(button(INPUT));
		await user.type(within(bar()).getByLabelText("reps"), "5");
		act(() => screen.getByRole("button", { name: /^squats, Thu/ }).focus());
		await user.keyboard("{ArrowLeft}");
		expect(bar()).toBe(before);
		expect(bar()).toHaveAccessibleName("Quick actions: squats, Wed Dec 09 2026");
		// Already before the day's entries have loaded: today's plan isn't yesterday's
		expect(isDisabled("Clear")).toBe(true);
		await settleIo();
		expect(isDisabled("Clear")).toBe(true);
		await user.keyboard("{ArrowRight}");
		await waitFor(() => expect(isDisabled("Clear")).toBe(false));
		expect(await entryRecords()).toHaveLength(1);
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
	});

	it.each(["Level", "Log/Plan"])(
		"T-14: a press on the selected cell first leaves %s, and the next one deselects it",
		async (view) => {
			const { container, user } = await setup([]);
			await user.click(button(view));
			expect(within(bar()).queryByRole("button", { name: view })).toBeNull();
			await user.click(cellButton(container, NOW, ROW.squats));
			expect(button(view)).toBeVisible();
			await user.click(cellButton(container, NOW, ROW.squats));
			expect(bar()).toBeNull();
		}
	);

	it.each(["Level", "Log/Plan"])(
		"T-15: selecting another cell while %s is open doesn't move the focus into the bar",
		async (view) => {
			const { container, user } = await setup([]);
			await user.click(button(view));
			// As in browsers where a click doesn't focus a button
			act(() => globalThis.document.activeElement.blur());
			fireEvent.click(cellButton(container, NOW, ROW.stretch));
			expect(button(view)).toBeVisible();
			expect(globalThis.document.body).toHaveFocus();
		}
	);

	it("Q-8: Level waits for the entry, and then shows its level and takes the focus", async () => {
		const { container, user } = await setupTracker([[PAST, SQUATS.id, { level: MEDIUM_LEVEL }]]);
		await select(user, container, NOW, ROW.squats);
		const read = db.entries.where.bind(db.entries);
		let release;
		const gate = new Promise((resolve) => (release = resolve));
		const spy = vi.spyOn(db.entries, "where").mockImplementation((index) => ({
			between: (...range) => ({
				toArray: () =>
					gate.then(() =>
						read(index)
							.between(...range)
							.toArray()
					),
			}),
		}));
		await user.click(cellButton(container, PAST, ROW.squats));
		await user.click(button("Level"));
		expect(within(bar()).queryByRole("button", { name: "Back" })).toBeNull();
		await act(async () => release());
		await waitFor(() => expect(button("Back")).toHaveFocus());
		expect(button("None")).toBeVisible();
		spy.mockRestore();
	});

	it("Q-11, Q-12: Clear right after Edit keeps the modal closed and its toast with Undo", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
		const read = holdCellRead();
		await user.click(button("Edit"));
		await user.click(button("Clear"));
		await read.release();
		expect(await screen.findByRole("button", { name: "Undo" })).toBeVisible();
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
	});

	it("Q-11: Done right after Edit keeps the modal closed and its toast with Undo", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
		const read = holdCellRead();
		await user.click(button("Edit"));
		await user.click(button("Done"));
		await read.release();
		expect(await screen.findByRole("button", { name: "Undo" })).toBeVisible();
		expect(screen.queryByRole("dialog")).toBeNull();
		expect((await stored(NOW, SQUATS.id)).details).toEqual([LOG]);
	});

	it("Q-7, M-32: Done ticks the lines, which makes the level done; Undo puts back what was there", async () => {
		const { user, seeded } = await setup([
			[
				NOW,
				SQUATS.id,
				{ details: [PLAN, LOG, PLAN], level: { ...MEDIUM_LEVEL, done: false }, notes: "kept" },
			],
		]);
		await pressDone(user);
		await waitFor(async () =>
			expect(await stored(NOW, SQUATS.id)).toEqual({
				...seeded[0],
				details: [LOG, LOG, LOG],
			})
		);
		await screen.findByRole("button", { name: /^squats, Thu Dec 10 2026, today, done level/ });
		expect(await screen.findByText("Set to done: squats, Thu Dec 10 2026.")).toBeVisible();
		await waitFor(() => expect(isDisabled("Done")).toBe(true)); // nothing is left
		expect(button("Done")).toHaveFocus();

		await user.click(screen.getByRole("button", { name: "Undo" }));
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]));
		await waitFor(() => expect(isDisabled("Done")).toBe(false));
	});

	it.each([
		["an empty cell", []],
		["an entry with only notes", [[NOW, SQUATS.id, { notes: "x" }]]],
	])("Q-7: Done gives %s level 0, which opens the level row on the buttons", async (_, entries) => {
		const { user, seeded } = await setup(entries);
		const level0 = { intensity: 0, recovery: 0, done: true };
		await pressDone(user);
		await waitFor(async () =>
			expect(await stored(NOW, SQUATS.id)).toMatchObject({ ...seeded[0], level: level0 })
		);
		await waitFor(() => expect(isDisabled("Done")).toBe(true));
		await user.click(button("Level"));
		expect(button("Custom")).toHaveAttribute("aria-expanded", "false");
		expect(button("None")).toHaveAttribute("aria-pressed", "true");
		// Nobody rated it: one tap on a level does, and one on None takes it away (M-14)
		await user.click(button("None"));
		await waitFor(async () => expect((await stored(NOW, SQUATS.id))?.level ?? null).toBeNull());
	});

	it.each([
		["only logs", [[NOW, SQUATS.id, { details: [LOG] }]], NOW],
		[
			"only logs with a level set as planned",
			[[NOW, SQUATS.id, { details: [LOG], level: { ...MEDIUM_LEVEL, done: false } }]],
			NOW,
		],
		["an entry that is done", [[NOW, SQUATS.id, { details: [LOG], level: MEDIUM_LEVEL }]], NOW],
		["a future day", [[FUTURE, SQUATS.id, { details: [PLAN] }]], FUTURE],
		["an empty future day", [], FUTURE],
	])("Q-7: Done is disabled for %s", async (_, entries, offset) => {
		const { user } = await setup(entries, offset);
		const before = await entryRecords();
		expect(isDisabled("Done")).toBe(true);
		await user.click(button("Done"));
		await settleIo();
		expect(await entryRecords()).toEqual(before);
	});

	it.each([
		[PAST, true],
		[NOW, true],
		[FUTURE, false],
	])("Q-8: on day %i a level is set with done %s, and the rest stays", async (offset, done) => {
		const { user, seeded } = await setup(
			[[offset, SQUATS.id, { details: [PLAN], notes: "kept" }]],
			offset
		);
		await user.click(button("Level"));
		expect(within(bar()).queryByRole("switch")).toBeNull();
		await user.click(button(/^Medium /));
		await waitFor(async () =>
			expect(await stored(offset, SQUATS.id)).toEqual({
				...seeded[0],
				level: { ...MEDIUM_LEVEL, done },
			})
		);
		await waitFor(() => expect(button("Level")).toHaveFocus());
	});

	it("Q-8, M-14, M-15: Level has Custom and None, and Back changes nothing", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { level: MEDIUM_LEVEL, notes: "kept" }]]);
		const before = await entryRecords();
		await user.click(button("Level"));
		expect(button("Back")).toHaveFocus();
		await user.click(button("Back"));
		expect(button("Level")).toHaveFocus();
		expect(await entryRecords()).toEqual(before);

		await user.click(button("Level"));
		await user.click(button("Custom"));
		await user.clear(within(bar()).getByLabelText("Intensity"));
		await user.type(within(bar()).getByLabelText("Intensity"), "3");
		await user.click(button("Save level"));
		await waitFor(async () =>
			expect((await stored(NOW, SQUATS.id)).level).toEqual({
				intensity: 3,
				recovery: 1,
				done: true,
			})
		);
		await waitFor(() => expect(button("Level")).toBeVisible());
		await user.click(button("Level"));
		// A custom level opens in Custom
		await user.click(button("Back"));
		await user.click(button("None"));
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).level).toBeNull());
	});

	it("Q-8, M-12, M-16: a long press on a level plans it, and only its description says so", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { details: [PLAN], level: MEDIUM_LEVEL }]]);
		await user.click(button("Level"));
		expect(button(/^Medium /)).toHaveAccessibleDescription(/Long press a level to plan it/);
		expect(within(bar()).getByText(/Long press a level/)).not.toBeVisible();
		hold(button(/^Medium /));
		await waitFor(() => expect(button("Level")).toBeVisible());
		expect((await stored(NOW, SQUATS.id)).level).toEqual({ ...MEDIUM_LEVEL, done: false });
	});

	it.each([
		["unchanged inputs", undefined, { intensity: 3, recovery: 1, done: false }],
		["another number", "5", { intensity: 5, recovery: 1, done: false }],
	])("Q-8, M-15: a long press on the tick plans the level with %s", async (_, typed, planned) => {
		const level = { intensity: 3, recovery: 1, done: true };
		const { user } = await setup([[NOW, SQUATS.id, { level }]]);
		await user.click(button("Level"));
		const intensity = within(bar()).getByRole("spinbutton", { name: "Intensity" });
		if (typed) {
			await user.clear(intensity);
			await user.type(intensity, typed);
		}
		hold(button("Save level"));
		await waitFor(() => expect(button("Level")).toBeVisible());
		expect((await stored(NOW, SQUATS.id)).level).toEqual(planned);
	});

	it("Q-8, M-32: the tick leaves a planned level that shows as done because of its lines", async () => {
		const level = { intensity: 3, recovery: 1, done: false };
		const { user } = await setup([[NOW, SQUATS.id, { details: [LOG], level }]]);
		await user.click(button("Level"));
		expect(within(bar()).getByRole("group", { name: "Level (done)" })).toBeVisible();
		await user.click(button("Save level"));
		await waitFor(() => expect(button("Level")).toBeVisible());
		expect((await stored(NOW, SQUATS.id)).level).toEqual(level);
	});

	it("Q-8: Custom's inputs are alone between Back and the tick, and Back drops what was typed", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { level: MEDIUM_LEVEL }]]);
		const before = await entryRecords();
		await user.click(button("Level"));
		await user.click(button("Custom"));
		expect(within(bar()).queryByRole("button", { name: /^Custom|None/ })).toBeNull();
		const names = within(bar())
			.getAllByRole("button")
			.map((b) => b.getAttribute("aria-label"));
		expect([names[0], names.at(-1)]).toEqual(["Back", "Save level"]);
		expect(button("Back")).toHaveFocus();
		await user.type(within(bar()).getByRole("spinbutton", { name: "Intensity" }), "5");
		await user.click(button("Back"));
		expect(button("Custom")).toHaveFocus();
		await user.click(button("Custom"));
		expect(within(bar()).getByRole("spinbutton", { name: "Intensity" })).toHaveValue("2");
		await user.click(button("Back"));
		await user.click(button("Back"));
		expect(button("Level")).toHaveFocus();
		expect(await entryRecords()).toEqual(before);
	});

	it.each([
		["unchanged inputs", async () => {}],
		[
			"emptied inputs",
			async (user) => {
				for (const name of ["Intensity", "Recovery"])
					await user.clear(within(bar()).getByRole("spinbutton", { name }));
			},
		],
	])("Q-8, M-15: the tick with %s leaves a done level as it is", async (_, edit) => {
		const level = { intensity: 3, recovery: 1, done: true };
		const { user } = await setup([[NOW, SQUATS.id, { level }]]);
		const before = await entryRecords();
		await user.click(button("Level"));
		await edit(user);
		await user.click(button("Save level"));
		await waitFor(() => expect(button("Level")).toHaveFocus());
		expect(await entryRecords()).toEqual(before);
	});

	it.each([
		[PAST, true],
		[NOW, true],
		[FUTURE, false],
	])(
		"Q-8, M-23: on day %i the tick leaves a planned custom level done %s",
		async (offset, done) => {
			const level = { intensity: 3, recovery: 1, done: false };
			const { user } = await setup([[offset, SQUATS.id, { level }]], offset);
			await user.click(button("Level"));
			expect(within(bar()).queryByRole("button", { name: "Mark done" })).toBeNull();
			expect(within(bar()).getByRole("group", { name: "Level (planned)" })).toBeVisible();
			// Enter does the same as the tick
			await user.type(within(bar()).getByRole("spinbutton", { name: "Intensity" }), "{Enter}");
			await waitFor(() => expect(button("Level")).toHaveFocus());
			expect((await stored(offset, SQUATS.id)).level).toEqual({ ...level, done });
		}
	);

	it("Q-8, Q-14: the second tap of a double tap on Custom or Back does nothing", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { level: MEDIUM_LEVEL }]]);
		await user.click(button("Level"));
		performance.now.mockReturnValue(1e9);
		await user.click(button("Custom"));
		await user.click(within(bar()).getByRole("spinbutton", { name: "Intensity" }));
		expect(button("Back")).toHaveFocus(); // no keyboard comes up
		await user.click(button("Back"));
		expect(button("Save level")).toBeVisible();
		performance.now.mockReturnValue(2e9);
		await user.click(button("Back"));
		await user.click(button("Back"));
		expect(button("Custom")).toBeVisible();
	});

	it("T-10: a screen reader hears what the cell holds after an action", async () => {
		const { container, user } = await setup([]);
		const said = () => bar().querySelector("[aria-live]");
		await waitFor(() => expect(said()).toHaveTextContent("empty"));
		const region = said();
		await user.click(button("Level"));
		await user.click(within(bar()).getByRole("button", { name: /^Medium/ }));
		await waitFor(() => expect(region).toHaveTextContent(/^done level, intensity \d$/));
		expect(said()).toBe(region); // the same one, or the change wouldn't be announced

		// Another cell is read by itself, so its content doesn't count as a change
		await user.click(cellButton(container, PAST, ROW.squats));
		await waitFor(() => expect(said()).toHaveTextContent("empty"));
		expect(said()).not.toBe(region);
	});

	it("Q-8, M-15: Custom's inputs stay as they are when another entry of the day changes", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { level: MEDIUM_LEVEL }]]);
		await user.click(button("Level"));
		await user.click(button("Custom"));
		// By role: the closed inputs are still in the page, but inert
		const intensity = () => within(bar()).queryByRole("spinbutton", { name: "Intensity" });
		expect(intensity()).toBeVisible();
		await act(() => seedEntry(NOW, STRETCH.id, { notes: "elsewhere" }));
		await screen.findByRole("button", { name: /^stretch, Thu Dec 10 2026, .*note/i });
		await settleIo();
		expect(intensity()).toBeVisible();
	});

	it.each([
		[PAST, true, true],
		[NOW, false, true],
		[FUTURE, false, false],
	])("Q-9: on day %i a new line has Done %s, enabled %s", async (offset, checked, isEnabled) => {
		const { user } = await setup([[offset, SQUATS.id, { details: [PLAN], notes: "x" }]], offset);
		await user.click(button(INPUT));
		const done = within(bar()).getByRole("checkbox", { name: "Done" });
		expect(done.checked).toBe(checked);
		expect(done.disabled).toBe(!isEnabled);
		const reps = within(bar()).getByLabelText("reps");
		expect(reps).toHaveValue("10");
		await user.clear(reps);
		await user.type(reps, "12");
		await user.click(button("Save line"));
		await waitFor(async () =>
			expect((await stored(offset, SQUATS.id)).details).toEqual([
				PLAN,
				line({ ...VALUES, "m-reps": 12 }, checked),
			])
		);
		expect((await stored(offset, SQUATS.id)).notes).toBe("x");
		await waitFor(() => expect(button(INPUT)).toHaveFocus());
	});

	it.each([
		[PAST, "Log"],
		[NOW, "Log/Plan"],
		[FUTURE, "Plan"],
	])("Q-9: on day %i the new line's button reads %s", async (offset, name) => {
		await setup([], offset);
		expect(button(INPUT)).toHaveAccessibleName(name);
	});

	it("Q-12, M-17: Clear removes the whole entry and keeps the cell selected; Undo puts it back", async () => {
		const { container, user, seeded } = await setup([
			[NOW, SQUATS.id, { details: [LOG, PLAN], level: MEDIUM_LEVEL, notes: "x" }],
		]);
		await user.click(button("Clear"));
		expect(
			await screen.findByText("Deleted squats, Thu Dec 10 2026: 2 lines, a done level and notes.")
		).toBeVisible();
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
		expect(cellButton(container, NOW, ROW.squats)).toHaveClass("pill--selected");
		await waitFor(() => expect(isDisabled("Clear")).toBe(true));
		expect(button("Clear")).toHaveFocus();
		await user.click(screen.getByRole("button", { name: "Undo" }));
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]));
	});

	it("Q-12: Clear is disabled on an empty cell", async () => {
		const { user } = await setup([]);
		expect(isDisabled("Clear")).toBe(true);
		await user.click(button("Clear"));
		await settleIo();
		expect(await entryRecords()).toEqual([]);
	});

	it("Q-14: Close deselects the cell, changes nothing and gives it the focus", async () => {
		const { container, user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
		const before = await entryRecords();
		await user.click(button("Close"));
		expect(bar()).toBeNull();
		expect(cellButton(container, NOW, ROW.squats)).not.toHaveClass("pill--selected");
		expect(cellButton(container, NOW, ROW.squats)).toHaveFocus();
		expect(await entryRecords()).toEqual(before);
		await select(user, container, NOW, ROW.yoga); // empty
		await user.click(button("Close"));
		expect(bar()).toBeNull();
	});

	it("Q-6, Q-13: Note opens the entry's note, and gets the focus back", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { notes: "Slow" }]]);
		await user.click(button("Note"));
		const box = within(bar()).getByRole("textbox", { name: "Note" });
		expect(box).toHaveValue("Slow");
		await user.type(box, "er");
		await user.click(button("Save note"));
		await waitFor(() => expect(button("Note")).toHaveFocus());
		expect((await stored(NOW, SQUATS.id)).notes).toBe("Slower");
	});

	it("Q-14: a double tap on the tick doesn't also press Close", async () => {
		const { user } = await setup([]);
		await user.click(button(INPUT));
		await user.click(button("Save line"));
		await waitFor(() => expect(button("Close")).toBeVisible());
		performance.now.mockReturnValue(0); // before the view came up
		await user.click(button("Close"));
		expect(bar()).not.toBeNull();
	});

	describe("on a phone", () => {
		const width = globalThis.innerWidth;
		beforeEach(() => (globalThis.innerWidth = 390));
		afterEach(() => (globalThis.innerWidth = width));
		const names = () =>
			within(bar())
				.getAllByRole("button")
				.map((b) => b.textContent || b.getAttribute("aria-label"));
		const MAIN = ["More", "Edit", "Note", "Level", "Log/Plan", "Done", "Close"];

		it("Q-6: Clear, Move and Duplicate are behind More; Back and Escape return", async () => {
			const { user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
			expect(names()).toEqual(MAIN);
			for (const leave of [() => user.click(button("Back")), () => user.keyboard("{Escape}")]) {
				await user.click(button("More"));
				expect(names()).toEqual(["Back", "Clear", "Move", "Duplicate"]);
				expect(button("Back")).toHaveFocus();
				await leave();
				expect(names()).toEqual(MAIN);
				expect(button("More")).toHaveFocus();
			}
		});

		it("Q-6, Q-14: Clear brings the quick actions back, and More is disabled on an empty cell", async () => {
			const { user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
			await user.click(button("More"));
			await user.click(button("Clear"));
			await waitFor(() => expect(names()).toEqual(MAIN));
			expect(await stored(NOW, SQUATS.id)).toBeFalsy();
			await waitFor(() => expect(isDisabled("More")).toBe(true));
			await user.click(button("More"));
			expect(names()).toEqual(MAIN);
		});

		it("Q-6: a phone that is turned to a wide screen leaves the second view", async () => {
			const { container, user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
			await user.click(button("More"));
			act(() => {
				globalThis.innerWidth = 800;
				globalThis.dispatchEvent(new Event("resize"));
			});
			expect(names()).toEqual(["Clear", "Move", "Duplicate", ...MAIN.slice(1)]);
			expect(cellButton(container, NOW, ROW.squats)).toHaveFocus();
		});

		it("Q-6, D-7: Duplicate in the second view starts the pick, and the bar returns with its first view", async () => {
			const { container, user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
			await user.click(button("More"));
			await user.click(button("Duplicate"));
			expect(await screen.findByText("Pick a day to copy to")).toBeVisible();
			await user.click(cellButton(container, PAST, ROW.squats));
			await waitFor(() => expect(bar()).not.toBeNull());
			expect(names()).toEqual(MAIN.with(4, "Log")); // a past day
		});
	});

	it("Q-9, Q-10: × and Escape discard the line; the next Escape ends the selection", async () => {
		const { user } = await setup([]);
		for (const discard of [
			() => user.click(button("Discard line")),
			() => user.keyboard("{Escape}"),
		]) {
			await user.click(button(INPUT));
			await discard();
			expect(button(INPUT)).toHaveFocus();
		}
		expect(await entryRecords()).toEqual([]);
		await user.keyboard("{Escape}");
		expect(bar()).toBeNull();
	});

	it("Q-9: Log/Plan is disabled without metrics and at 20 lines", async () => {
		const { container, user } = await setup([
			[NOW, SQUATS.id, { details: Array(20).fill(PLAN) }],
			[NOW, STRETCH.id, { details: Array(19).fill(line({ "m-mins": 1 })) }],
		]);
		expect(isDisabled(INPUT)).toBe(true);
		await select(user, container, NOW, ROW.stretch);
		expect(isDisabled(INPUT)).toBe(false);
		await select(user, container, NOW, ROW.yoga);
		expect(isDisabled(INPUT)).toBe(true);
	});

	it("Q-11: an action changes the entry as it is by then, and never warns", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
		await user.click(button(INPUT));
		// Another tab changes it meanwhile
		await seedEntry(NOW, SQUATS.id, { details: [LOG, LOG], notes: "newer" });
		await user.click(button("Save line"));
		await waitFor(async () =>
			expect(await stored(NOW, SQUATS.id)).toMatchObject({
				details: [LOG, LOG, PLAN],
				notes: "newer",
			})
		);
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("Q-11, M-17: a later quick action ends Done's toast, whose Undo is no longer possible", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
		await pressDone(user);
		await screen.findByRole("button", { name: "Undo" });
		await user.click(button(INPUT));
		await user.click(button("Save line"));
		await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
	});

	it("Q-11, #422: Undo of another cell's toast waits for a quick action that is being stored", async () => {
		const { container, user } = await setup([
			[NOW, SQUATS.id, { details: [PLAN] }],
			[NOW, STRETCH.id, { details: [line({ "m-mins": 5 }, false)] }],
		]);
		await pressDone(user);
		await screen.findByRole("button", { name: "Undo" });
		await select(user, container, NOW, ROW.stretch);
		await waitFor(() => expect(isDisabled("Done")).toBe(false));

		const release = await holdWrites();
		await user.click(button("Done"));
		expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
		await user.keyboard("{Control>}z{/Control}");
		await release();

		// The second action's toast, whose Undo takes back that action only
		await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("stretch"));
		await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled());
		await user.keyboard("{Control>}z{/Control}");
		await waitFor(async () => expect((await stored(NOW, STRETCH.id)).details[0].done).toBe(false));
		expect((await stored(NOW, SQUATS.id)).details[0].done).toBe(true);
	});

	it("ADR 0034: a failed write shows the alert and keeps the line", async () => {
		const { user } = await setup([]);
		await user.click(button(INPUT));
		const reps = within(bar()).getByLabelText("reps");
		await user.clear(reps);
		await user.type(reps, "12");
		vi.spyOn(db.entries, "put").mockRejectedValue(new Error("The disk is full"));
		await user.click(button("Save line"));
		expect(await screen.findByText("The disk is full")).toBeVisible();
		expect(within(bar()).getByLabelText("reps")).toHaveValue("12");
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
	});

	it("M-15, ADR 0034: a failed write shows the alert and keeps what was typed in Custom", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { level: MEDIUM_LEVEL }]]);
		await user.click(button("Level"));
		await user.click(button("Custom"));
		const intensity = within(bar()).getByRole("spinbutton", { name: "Intensity" });
		await user.clear(intensity);
		await user.type(intensity, "3");
		vi.spyOn(db.entries, "put").mockRejectedValue(new Error("The disk is full"));
		await user.click(button("Save level"));
		expect(await screen.findByText("The disk is full")).toBeVisible();
		expect(within(bar()).getByRole("spinbutton", { name: "Intensity" })).toHaveValue("3");
	});

	it("Q-7 to Q-9: the second tap of a double tap does nothing", async () => {
		const { user } = await setup([[NOW, SQUATS.id, { details: [PLAN] }]]);
		const before = await entryRecords();
		// The next view is up, and the clock stands still
		performance.now.mockReturnValue(1e6);
		await user.click(button(INPUT));
		await user.click(button("Save line"));
		await user.click(button("Discard line"));
		expect(button("Save line")).toBeVisible();
		performance.now.mockReturnValue(2e6);
		await user.click(button("Discard line"));
		await user.click(button("Done"));
		await settleIo();
		expect(await entryRecords()).toEqual(before);
		performance.now.mockReturnValue(3e6);
		await user.click(button("Level"));
		await user.click(button(/^Medium /));
		await settleIo();
		expect(await entryRecords()).toEqual(before);
		// The keyboard has no double tap
		button(/^Medium /).focus();
		await user.keyboard("{Enter}");
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).level?.levelId).toBe("l-med"));
	});

	it("ADR 0034: the cell stays selected while a write runs", async () => {
		const { container, user } = await setup([]);
		await user.click(button(INPUT));
		const release = await holdWrites();
		await user.click(button("Save line"));
		await user.keyboard("{Escape}");
		await user.click(cellButton(container, NOW, ROW.stretch));
		await user.click(globalThis.document.body);
		expect(bar()).toHaveAccessibleName("Quick actions: squats, Thu Dec 10 2026");
		expect(button("Save line")).toBeDisabled();
		await release();
		await waitFor(() => expect(button(INPUT)).toBeVisible());
	});

	it("Q-8 (provisional, unlike ADR 0034 section 3): Level starts anew from a level that changes elsewhere", async () => {
		const custom = (intensity) => ({ intensity, recovery: 1, done: true });
		const { user } = await setup([[NOW, SQUATS.id, { level: custom(3) }]]);
		await user.click(button("Level"));
		const intensity = () => within(bar()).getByLabelText("Intensity");
		expect(intensity()).toHaveValue("3");
		await seedEntry(NOW, SQUATS.id, { level: custom(8) });
		await waitFor(() => expect(intensity()).toHaveValue("8"));
	});

	it("Q-11, M-21: a quick action keeps the values of a metric that the target no longer has", async () => {
		const old = line({ "m-mins": 5, "m-gone": 7 }, false);
		const { user } = await setup([[NOW, STRETCH.id, { details: [old] }]], NOW, ROW.stretch);
		await pressDone(user);
		await waitFor(async () =>
			expect((await stored(NOW, STRETCH.id)).details).toEqual([{ ...old, done: true }])
		);
	});

	it("T-2, Q-7: after midnight a cell of tomorrow follows today's rules", async () => {
		await setup([[FUTURE, SQUATS.id, { details: [PLAN] }]], FUTURE);
		expect(isDisabled("Done")).toBe(true);
		vi.setSystemTime(new Date(2026, 11, 11, 0, 1));
		act(() => globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange")));
		expect(isDisabled("Done")).toBe(false);
	});

	it("Q-7: a level alone can be set to done", async () => {
		const level = entryLevel({ levelId: "l-calm", intensity: 1, recovery: 0, done: false });
		const { user } = await setup([[NOW, YOGA.id, { level }]], NOW, ROW.yoga);
		await pressDone(user);
		await waitFor(async () => expect((await stored(NOW, YOGA.id)).level.done).toBe(true));
	});
});
