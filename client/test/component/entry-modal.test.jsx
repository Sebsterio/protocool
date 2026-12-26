// The Entry modal (spec: tracker.md, M-1 to M-23). Written before the code (#160), to the accessible names of #160's
// brief; #162 built the modal.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
	FUTURE,
	MEDIUM_LEVEL,
	NOW,
	PAST,
	PLAIN,
	ROW,
	SQUATS,
	SQUATS_LINE,
	STRETCH,
	TODAY,
	TWINS,
	YOGA,
	clearCell,
	entryChanges,
	entryLevel,
	entryRecords,
	fixToday,
	hold,
	levelButton,
	line,
	lineItems,
	openCell,
	pressDone,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";
import { countEntryWrites } from "./writes.js";

fixToday();

const button = (dialog, name) => within(dialog).getByRole("button", { name });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const field = (item, name) => within(item).getByRole("spinbutton", { name });
const done = (item) => within(item).getByRole("checkbox", { name: "Done" });
const setNumber = async (user, input, text) => {
	await user.clear(input);
	await user.type(input, text);
};
const pressed = (dialog, label) => levelButton(dialog, label).getAttribute("aria-pressed");
// Whether the level's button has `word` in its accessible name or its accessible description (case-insensitive)
const exposes = (dialog, label, word) => {
	const group = within(within(dialog).getByRole("group", { name: "Level" }));
	const target = levelButton(dialog, label);
	const has = (text) => text.toLowerCase().includes(word);
	const among = (options) => group.queryAllByRole("button", options).includes(target);
	return among({ name: has }) || among({ description: has });
};

const PLAN = { ...SQUATS_LINE, done: false };
const withLine = (offset = NOW, extra = {}) => [
	offset,
	SQUATS.id,
	{ details: [SQUATS_LINE], ...extra },
];

describe("Entry modal: header and notes", () => {
	it("M-1: the title is 'Add entry' for an empty cell, else 'Edit entry'", async () => {
		const { container, user } = await setupTracker([
			withLine(),
			[NOW, YOGA.id, { level: entryLevel({ levelId: "l-calm", intensity: 1, recovery: 0 }) }],
			[NOW, PLAIN.id, { notes: "just a note" }],
		]);

		let dialog = await openCell(user, container, NOW, ROW.stretch);
		expect(within(dialog).getByText("Add entry")).toBeVisible();
		await pressDone(user, dialog);

		for (const row of [ROW.squats, ROW.yoga, ROW.plain]) {
			dialog = await openCell(user, container, NOW, row);
			expect(within(dialog).getByText("Edit entry")).toBeVisible();
			await pressDone(user, dialog);
		}
	});

	it("M-2: the modal shows the target's name, the date and description", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(within(dialog).getByText("squats")).toBeVisible();
		expect(within(dialog).getByText("Barbell back squats")).toBeVisible();
		expect(dialog.textContent).toMatch(/\b(Dec(ember)?|12)\b/);
		expect(dialog.textContent).toMatch(/\b0?10\b/);
		await pressDone(user, dialog);

		// A target without a description shows none, and the date follows the cell
		const other = await openCell(user, container, PAST, ROW.stretch);
		expect(within(other).getByText("stretch")).toBeVisible();
		expect(within(other).queryByText("Barbell back squats")).toBeNull();
		expect(other.textContent).toMatch(/\b0?9\b/);
	});

	it("M-3: the Notes box takes several lines, saved with the entry", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.yoga);
		const notes = within(dialog).getByRole("textbox", { name: "Notes" });
		expect(notes.tagName).toBe("TEXTAREA");
		await user.type(notes, "first line{Enter}second line");
		expect(notes).toHaveValue("first line\nsecond line");
		await pressDone(user, dialog);

		await waitFor(async () =>
			expect((await stored(NOW, YOGA.id))?.notes).toBe("first line\nsecond line")
		);
	});

	it("M-3: Notes hold up to 1000 characters", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.yoga);
		const notes = within(dialog).getByRole("textbox", { name: "Notes" });
		await user.click(notes);
		await user.paste("x".repeat(1005));
		await pressDone(user, dialog);
		await settleIo();
		const notesStored = (await stored(NOW, YOGA.id))?.notes ?? "";
		expect(notesStored.length).toBeLessThanOrEqual(1000);
	});

	it("M-3: Notes belong to the entry, not to the target", async () => {
		const { container, user } = await setupTracker([withLine(NOW, { notes: "today only" })]);
		let dialog = await openCell(user, container, NOW, ROW.squats);
		expect(within(dialog).getByRole("textbox", { name: "Notes" })).toHaveValue("today only");
		await pressDone(user, dialog);

		dialog = await openCell(user, container, PAST, ROW.squats);
		expect(within(dialog).getByRole("textbox", { name: "Notes" })).toHaveValue("");
	});
});

describe("Entry modal: details", () => {
	it("M-4: lines, each with one input per metric and a Done box", async () => {
		const second = line({ "m-sets": 4, "m-reps": 8, "m-kg": 25 }, false);
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [SQUATS_LINE, second] }),
		]);
		const dialog = await openCell(user, container, NOW, ROW.squats);

		const [log, plan] = lineItems(dialog);
		expect(lineItems(dialog)).toHaveLength(2);
		expect(field(log, "sets")).toHaveValue("3");
		expect(field(log, "reps")).toHaveValue("10");
		expect(field(log, "kg")).toHaveValue("20");
		expect(done(log)).toBeChecked();
		expect(field(plan, "sets")).toHaveValue("4");
		expect(field(plan, "kg")).toHaveValue("25");
		expect(done(plan)).not.toBeChecked();
		expect(within(plan).getByRole("button", { name: "Remove line 2" })).toBeVisible();
	});

	it("M-4: a checkbox metric shows as a checkbox", async () => {
		const { container, user } = await setupTracker([
			[NOW, STRETCH.id, { details: [line({ "m-mins": 5, "m-warm": true })] }],
		]);
		const dialog = await openCell(user, container, NOW, ROW.stretch);
		const [item] = lineItems(dialog);
		expect(within(item).getByRole("checkbox", { name: "warm" })).toBeChecked();
		expect(field(item, "mins")).toHaveValue("5");
	});

	it("M-4: an emptied number box leaves the line without that value", async () => {
		const { container, user } = await setupTracker([withLine()]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const [item] = lineItems(dialog);
		await user.clear(field(item, "kg"));
		expect(field(item, "kg")).toHaveValue("");
		await pressDone(user, dialog);

		await waitFor(async () => {
			const [saved] = (await stored(NOW, SQUATS.id)).details;
			expect(saved.values).toEqual({ "m-sets": 3, "m-reps": 10 });
		});
	});

	it("M-4: number values are whole numbers from 0 to 999", async () => {
		const { container, user } = await setupTracker([withLine()]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const [item] = lineItems(dialog);
		await setNumber(user, field(item, "sets"), "1500");
		await pressDone(user, dialog);
		await settleIo();
		const entry = await stored(NOW, SQUATS.id);
		for (const { values } of entry.details) {
			for (const value of Object.values(values)) {
				if (typeof value === "number") {
					expect(Number.isInteger(value) && value >= 0 && value <= 999).toBe(true);
				}
			}
		}
	});

	it.each([
		["12.25", 12],
		["2,5", 3],
		["-5", 5],
		["1e3", 13],
		["1.2.5", 1],
	])("M-4: %s typed key by key stands for the whole number %i", async (typed, number) => {
		const { container, user } = await setupTracker([withLine()]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const box = field(lineItems(dialog)[0], "kg");
		await setNumber(user, box, typed);
		await user.tab();
		expect(box).toHaveValue(String(number));
		await pressDone(user, dialog);

		await waitFor(async () => {
			const [saved] = (await stored(NOW, SQUATS.id)).details;
			expect(saved.values["m-kg"]).toBe(number);
		});
	});

	it("M-4: a number box keeps the text as typed until it loses the focus", async () => {
		const { container, user } = await setupTracker([withLine()]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const box = field(lineItems(dialog)[0], "kg");
		await setNumber(user, box, "12.25");
		expect(box).toHaveValue("12.25");
		await user.keyboard("{ArrowUp}");
		expect(box).toHaveValue("13");
		// Back at the number that the old text stood for, the box doesn't show that text again
		await user.keyboard("{ArrowDown}");
		expect(box).toHaveValue("12");
	});

	it("M-4: an entry holds at most 20 lines", async () => {
		const twenty = Array.from({ length: 20 }, (_, i) =>
			line({ "m-sets": i, "m-reps": 10, "m-kg": 20 })
		);
		const { container, user } = await setupTracker([withLine(NOW, { details: twenty })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(lineItems(dialog)).toHaveLength(20);
		for (const name of ["Add log", "Add plan"]) {
			const add = within(dialog).queryByRole("button", { name });
			expect(add === null || add.disabled).toBe(true);
		}
	});

	it("M-4: a target with no metrics has no Details section", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.yoga);
		expect(within(dialog).getByRole("textbox", { name: "Notes" })).toBeVisible();
		expect(within(dialog).queryByRole("list", { name: "Details" })).toBeNull();
		expect(within(dialog).queryByRole("button", { name: "Add log" })).toBeNull();
		await pressDone(user, dialog);

		const withMetrics = await openCell(user, container, NOW, ROW.squats);
		expect(within(withMetrics).getByRole("list", { name: "Details" })).toBeVisible();
	});

	it("M-5: an empty cell opens with no lines", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(within(dialog).queryAllByRole("listitem")).toHaveLength(0);
		expect(button(dialog, "Add log")).toBeVisible();
	});

	it("M-5: an entry can have a level and no lines", async () => {
		const { container, user, seeded } = await setupTracker([
			withLine(PAST, { details: [], level: MEDIUM_LEVEL }),
		]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		expect(within(dialog).queryAllByRole("listitem")).toHaveLength(0);
		expect(pressed(dialog, "Medium")).toBe("true");
		await pressDone(user, dialog);

		await settleIo();
		expect(await stored(PAST, SQUATS.id)).toEqual(seeded[0]);
	});

	it("M-6: Add log shows today and past, Add plan today and future", async () => {
		const { container, user } = await setupTracker();
		const expected = [
			[PAST, true, false],
			[NOW, true, true],
			[FUTURE, false, true],
		];
		for (const [offset, log, plan] of expected) {
			const dialog = await openCell(user, container, offset, ROW.squats);
			expect(!!within(dialog).queryByRole("button", { name: "Add log" })).toBe(log);
			expect(!!within(dialog).queryByRole("button", { name: "Add plan" })).toBe(plan);
			await pressDone(user, dialog);
		}
	});

	it("M-6: a new line goes last with defaults; Done ticked for a log", async () => {
		const first = line({ "m-sets": 5, "m-reps": 6, "m-kg": 7 });
		const { container, user } = await setupTracker([withLine(NOW, { details: [first] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);

		await user.click(button(dialog, "Add plan"));
		await user.click(button(dialog, "Add log"));
		const [existing, plan, log] = lineItems(dialog);
		expect(lineItems(dialog)).toHaveLength(3);
		expect(field(existing, "sets")).toHaveValue("5");
		for (const item of [plan, log]) {
			expect(field(item, "sets")).toHaveValue("3");
			expect(field(item, "reps")).toHaveValue("10");
			expect(field(item, "kg")).toHaveValue("20");
		}
		expect(done(plan)).not.toBeChecked();
		expect(done(log)).toBeChecked();
		await pressDone(user, dialog);

		await waitFor(async () =>
			expect((await stored(NOW, SQUATS.id)).details.map((l) => l.done)).toEqual([true, false, true])
		);
	});

	it("M-7: each line's Remove button is named by the line's position", async () => {
		const second = line({ "m-sets": 4, "m-reps": 8, "m-kg": 25 }, false);
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [SQUATS_LINE, second] }),
		]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const [first, next] = lineItems(dialog);
		for (const [row, name] of [
			[first, "Remove line 1"],
			[next, "Remove line 2"],
		]) {
			const remove = within(row).getByRole("button", { name });
			expect(remove).toHaveTextContent("");
			expect(remove.querySelector("svg")).toBeVisible();
		}
	});

	it("M-7: each line can be removed", async () => {
		const second = line({ "m-sets": 4, "m-reps": 8, "m-kg": 25 }, false);
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [SQUATS_LINE, second] }),
		]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(lineItems(dialog)[0]).getByRole("button", { name: "Remove line 1" }));
		expect(lineItems(dialog)).toHaveLength(1);
		expect(field(lineItems(dialog)[0], "sets")).toHaveValue("4");
		await pressDone(user, dialog);

		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).details).toEqual([second]));
	});

	it("M-8: on a future day, Done can't be ticked", async () => {
		const plan = line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 }, false);
		const { container, user } = await setupTracker([withLine(FUTURE, { details: [plan] })]);
		const dialog = await openCell(user, container, FUTURE, ROW.squats);
		expect(done(lineItems(dialog)[0])).toBeDisabled();

		await user.click(button(dialog, "Add plan"));
		const added = lineItems(dialog)[1];
		expect(done(added)).toBeDisabled();
		expect(done(added)).not.toBeChecked();
	});

	it("M-9: on a past day, a plan stays a plan; tick it done later", async () => {
		const plan = line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 }, false);
		const { container, user } = await setupTracker([withLine(PAST, { details: [plan] })]);

		let dialog = await openCell(user, container, PAST, ROW.squats);
		expect(done(lineItems(dialog)[0])).toBeEnabled();
		expect(done(lineItems(dialog)[0])).not.toBeChecked();
		await pressDone(user, dialog); // untouched: still a plan
		await settleIo();
		expect((await stored(PAST, SQUATS.id)).details[0].done).toBe(false);

		dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(done(lineItems(dialog)[0]));
		await pressDone(user, dialog);
		await waitFor(async () => expect((await stored(PAST, SQUATS.id)).details[0].done).toBe(true));
	});
});

describe("Entry modal: level", () => {
	it("M-10, M-14: the row has Custom, None, and the levels with their recovery", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const group = within(dialog).getByRole("group", { name: "Level" });
		const buttons = within(group).getAllByRole("button");

		expect(buttons).toHaveLength(5);
		["Light", "Medium", "Hard"].forEach((label, i) =>
			expect(buttons[i + 2].textContent.startsWith(label)).toBe(true)
		);
		expect(buttons[3]).toHaveTextContent("1"); // Medium: 1 day of recovery
		expect(buttons[4]).toHaveTextContent("2"); // Hard: 2 days
		expect(buttons[0]).toHaveTextContent("Custom");
		expect(buttons[1]).toHaveAccessibleName("None");
	});

	it("M-10: a target with no levels shows only Custom and None", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.plain);
		const group = within(dialog).getByRole("group", { name: "Level" });
		const buttons = within(group).getAllByRole("button");
		expect(buttons).toHaveLength(2);
		expect(buttons[0]).toHaveTextContent("Custom");
		expect(buttons[1]).toHaveTextContent("None");
	});

	it("M-11: the selected level is planned or done, and has no Done box", async () => {
		const { container, user } = await setupTracker([
			withLine(PAST, { details: [], level: MEDIUM_LEVEL }),
			withLine(FUTURE, {
				details: [],
				level: { ...MEDIUM_LEVEL, levelId: "l-hard", intensity: 3, recovery: 2, done: false },
			}),
		]);

		let dialog = await openCell(user, container, PAST, ROW.squats);
		expect(pressed(dialog, "Medium")).toBe("true");
		expect(pressed(dialog, "Light")).toBe("false");
		expect(pressed(dialog, "Hard")).toBe("false");
		expect(
			within(within(dialog).getByRole("group", { name: "Level" })).queryByRole("checkbox")
		).toBeNull();
		await pressDone(user, dialog);

		dialog = await openCell(user, container, FUTURE, ROW.squats);
		expect(pressed(dialog, "Hard")).toBe("mixed");
		expect(pressed(dialog, "Medium")).toBe("false");
		expect(pressed(dialog, "Light")).toBe("false");
	});

	it("M-12: past day: a tap sets the level done, saves edits and closes", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "felt good");
		await user.click(levelButton(dialog, "Medium"));
		await closed();

		await waitFor(async () =>
			expect(await stored(PAST, SQUATS.id)).toMatchObject({
				notes: "felt good",
				level: { levelId: "l-med", intensity: 2, recovery: 1, done: true },
			})
		);
	});

	it("M-12: on a future day a tap sets the level as planned", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, FUTURE, ROW.squats);
		await user.click(levelButton(dialog, "Hard"));
		await closed();
		await waitFor(async () =>
			expect((await stored(FUTURE, SQUATS.id)).level).toEqual({
				levelId: "l-hard",
				intensity: 3,
				recovery: 2,
				done: false,
			})
		);
	});

	it.each([
		["today", NOW],
		["a past day", PAST],
	])(
		"M-12, M-13: on %s a press sets the level as done, a long press as planned",
		async (_, day) => {
			const { container, user } = await setupTracker([withLine(day, { details: [PLAN] })]);
			let dialog = await openCell(user, container, day, ROW.squats);
			expect(within(dialog).queryByRole("switch")).toBeNull();
			await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "both store it");
			hold(levelButton(dialog, "Medium"));
			await closed();
			expect(await stored(day, SQUATS.id)).toMatchObject({
				notes: "both store it",
				details: [PLAN],
				level: { ...MEDIUM_LEVEL, done: false },
			});

			// The selected level's button switches it between the two
			dialog = await openCell(user, container, day, ROW.squats);
			await user.click(levelButton(dialog, "Medium"));
			await closed();
			expect((await stored(day, SQUATS.id)).level).toEqual(MEDIUM_LEVEL);
			dialog = await openCell(user, container, day, ROW.squats);
			levelButton(dialog, "Medium").focus();
			await user.keyboard("{Shift>}{Enter}{/Shift}");
			await closed();
			expect((await stored(day, SQUATS.id)).level.done).toBe(false);
		}
	);

	it("M-12: a long press plans on a future day too, and moving the finger cancels it", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, FUTURE, ROW.squats);
		const hard = levelButton(dialog, "Hard");
		fireEvent.pointerDown(hard, { isPrimary: true, button: 0, clientX: 0, clientY: 0 });
		fireEvent.pointerMove(hard, { clientX: 11, clientY: 0 });
		await act(() => new Promise((resolve) => setTimeout(resolve, 450)));
		expect(dialog).toBeVisible();
		hold(hard);
		await closed();
		expect((await stored(FUTURE, SQUATS.id)).level).toMatchObject({
			levelId: "l-hard",
			done: false,
		});
	});

	it("M-32: ticking the last plan shows the level as done, and unticking it as it was set", async () => {
		const planned = { ...MEDIUM_LEVEL, done: false };
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [PLAN], level: planned }),
		]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(pressed(dialog, "Medium")).toBe("mixed");
		await user.click(done(lineItems(dialog)[0]));
		expect(pressed(dialog, "Medium")).toBe("true");
		await waitFor(async () =>
			expect(await stored(NOW, SQUATS.id)).toMatchObject({
				details: [SQUATS_LINE],
				level: planned, // no change to the lines writes it
			})
		);
		await user.click(done(lineItems(dialog)[0]));
		expect(pressed(dialog, "Medium")).toBe("mixed");
	});

	it("M-32, M-14, M-11: with only logs and no level, None is selected, and a tap only closes", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(pressed(dialog, "None")).toBe("true");
		expect(pressed(dialog, "Custom")).toBe("false");
		const writes = countEntryWrites();
		await user.click(button(dialog, "None"));
		await closed();
		expect(writes).toHaveLength(0);
	});

	it("M-14: None removes a stored level 0", async () => {
		const level = { intensity: 0, recovery: 0, done: true };
		const { container, user } = await setupTracker([[NOW, SQUATS.id, { level }]]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(pressed(dialog, "None")).toBe("true");
		await user.click(button(dialog, "None"));
		await closed();
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
	});

	it("M-12: a level planned earlier stays planned; a tap logs it done", async () => {
		const planned = { ...MEDIUM_LEVEL, done: false };
		const { container, user } = await setupTracker([
			withLine(PAST, { details: [], level: planned }),
		]);

		let dialog = await openCell(user, container, PAST, ROW.squats);
		expect(pressed(dialog, "Medium")).toBe("mixed");
		await pressDone(user, dialog);
		await settleIo();
		expect((await stored(PAST, SQUATS.id)).level).toEqual(planned);

		dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(levelButton(dialog, "Hard"));
		await closed();
		await waitFor(async () => expect((await stored(PAST, SQUATS.id)).level.done).toBe(true));
	});

	it("M-12: other edits with the level untouched keep its state, custom too", async () => {
		const custom = entryLevel({ intensity: 7, recovery: 5, done: false });
		const { container, user } = await setupTracker([
			withLine(PAST, { details: [], level: custom }),
		]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "edited");
		await pressDone(user, dialog);

		await waitFor(async () =>
			expect(await stored(PAST, SQUATS.id)).toMatchObject({ notes: "edited", level: custom })
		);
		expect((await stored(PAST, SQUATS.id)).level).not.toHaveProperty("levelId");
	});

	it("M-13, M-16: a note on the long press, but not on a future day or while all lines are logs", async () => {
		const { container, user } = await setupTracker([
			withLine(PAST, { details: [PLAN] }),
			withLine(NOW, { details: [PLAN] }),
			withLine(FUTURE, { details: [PLAN] }),
		]);
		const note = (dialog) => within(dialog).queryByText(/Long press a level to plan it/);
		for (const day of [PAST, FUTURE, NOW]) {
			const dialog = await openCell(user, container, day, ROW.squats);
			if (day === FUTURE) {
				expect(note(dialog)).toBeNull();
				expect(levelButton(dialog, "Medium")).toHaveAccessibleDescription("");
			} else {
				expect(note(dialog)).toBeVisible();
				expect(levelButton(dialog, "Medium")).toHaveAccessibleDescription(
					"Long press a level to plan it, or press Shift+Enter."
				);
			}
			if (day !== NOW) await pressDone(user, dialog);
		}
		const dialog = screen.getByRole("dialog");
		await user.click(done(lineItems(dialog)[0]));
		expect(note(dialog)).not.toBeVisible();
		expect(levelButton(dialog, "Medium")).toHaveAccessibleDescription("");
	});

	it("M-14: None removes the level, saves and closes", async () => {
		const { container, user } = await setupTracker([withLine(PAST, { level: MEDIUM_LEVEL })]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(button(dialog, "None"));
		await closed();
		await waitFor(async () =>
			expect(await stored(PAST, SQUATS.id)).toMatchObject({ level: null, details: [SQUATS_LINE] })
		);
	});

	it("M-7: a line's Remove button is the first control of its row", async () => {
		const { container, user } = await setupTracker([withLine(PAST, { level: null })]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		const row = within(dialog).getByRole("listitem");
		expect(row.querySelector("button, input")).toHaveAccessibleName("Remove line 1");
	});

	it("M-14: None is selected without a level, and then only closes; an entry that it empties is deleted", async () => {
		const { container, user } = await setupTracker([
			[PAST, YOGA.id, { level: entryLevel({ levelId: "l-calm", intensity: 1, recovery: 0 }) }],
			[NOW, YOGA.id, { details: [], level: null, notes: "no level here" }],
		]);

		let dialog = await openCell(user, container, NOW, ROW.yoga);
		expect(button(dialog, "None")).toHaveAttribute("aria-pressed", "true");
		expect(within(dialog).getByRole("textbox", { name: "Notes" })).toHaveValue("no level here");
		const writes = countEntryWrites();
		await user.click(button(dialog, "None"));
		await closed();
		expect(writes).toHaveLength(0);

		dialog = await openCell(user, container, PAST, ROW.yoga);
		expect(button(dialog, "None")).toHaveAttribute("aria-pressed", "false");
		await user.click(button(dialog, "None"));
		await closed();
		await waitFor(async () => expect(await stored(PAST, YOGA.id)).toBeFalsy());
	});

	// What the M-23 tests plan: a level the target never had, and one it no longer has
	const CUSTOM_PLAN = entryLevel({ intensity: 7, recovery: 5, done: false });
	const LOST_PLAN = { ...CUSTOM_PLAN, levelId: "l-deleted" };

	it.each([
		["custom", "today", NOW, CUSTOM_PLAN],
		["custom", "a past day", PAST, CUSTOM_PLAN],
		["deleted", "today", NOW, LOST_PLAN],
		["deleted", "a past day", PAST, LOST_PLAN],
	])(
		"M-23: Mark done logs a planned %s level on %s, saves the edits and closes",
		async (_kind, _day, offset, level) => {
			const { container, user } = await setupTracker([
				withLine(offset, { details: [PLAN], level }),
			]);
			const dialog = await openCell(user, container, offset, ROW.squats);
			await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "edited");
			await user.click(button(dialog, "Mark done"));
			await closed();
			expect(await stored(offset, SQUATS.id)).toMatchObject({
				notes: "edited",
				details: [PLAN],
			});
			expect((await stored(offset, SQUATS.id)).level).toEqual({ ...level, done: true });
		}
	);

	it("M-23, M-32: no Mark done while all lines are logs: the level is done then", async () => {
		const { container, user } = await setupTracker([withLine(NOW, { level: CUSTOM_PLAN })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(button(dialog, "Custom (done)")).toBeVisible();
		expect(within(dialog).queryByRole("button", { name: "Mark done" })).toBeNull();
	});

	it("#215: Mark done keeps the planned values, not what was typed in Custom", async () => {
		const { container, user } = await setupTracker([
			withLine(PAST, { details: [PLAN], level: CUSTOM_PLAN }),
		]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Intensity" }), "2");
		await user.click(button(dialog, "Mark done"));
		await closed();
		expect((await stored(PAST, SQUATS.id)).level).toEqual({ ...CUSTOM_PLAN, done: true });
	});

	it.each([
		["a custom level on a future day", FUTURE, CUSTOM_PLAN],
		["a deleted level on a future day", FUTURE, LOST_PLAN],
		["a custom level that is done", PAST, { ...CUSTOM_PLAN, done: true }],
		["a deleted level that is done", NOW, { ...LOST_PLAN, done: true }],
		["a planned level of the target", NOW, { ...MEDIUM_LEVEL, done: false }],
		["no level", NOW, null],
	])("M-23: no Mark done for %s", async (_name, offset, level) => {
		const { container, user } = await setupTracker([withLine(offset, { details: [PLAN], level })]);
		const dialog = await openCell(user, container, offset, ROW.squats);
		expect(within(dialog).queryByRole("button", { name: "Mark done" })).toBeNull();
	});

	it.each([
		["custom", CUSTOM_PLAN],
		["lost", LOST_PLAN],
	])("M-11, M-16, M-21: Custom announces a %s level open and closed", async (_kind, plan) => {
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [PLAN], level: plan }),
			withLine(PAST, { level: { ...plan, done: true } }),
		]);
		for (const [offset, name, value] of [
			[NOW, "Custom (planned)", "mixed"],
			[PAST, "Custom (done)", "true"],
		]) {
			const dialog = await openCell(user, container, offset, ROW.squats);
			const custom = button(dialog, name);
			expect(custom).toHaveAttribute("aria-expanded", "true");
			expect(custom).toHaveAttribute("aria-pressed", value);
			await user.click(custom);
			expect(button(dialog, name)).toHaveAttribute("aria-expanded", "false");
			expect(custom).toHaveAttribute("aria-pressed", value);
			expect(within(dialog).queryByRole("button", { name: "Mark done" })).toBeNull();
			await pressDone(user, dialog);
		}
	});

	it("M-15, Q-7: a level that Done set without a rating opens on the level buttons", async () => {
		const { container, user } = await setupTracker([
			withLine(NOW, { level: { intensity: 0, recovery: 0, done: true } }),
		]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(button(dialog, "Custom")).toHaveAttribute("aria-expanded", "false");
		expect(pressed(dialog, "None")).toBe("true"); // M-11
	});

	it("M-32, M-11, Q-7: a planned level of only zeros is level 0 once all lines are logs", async () => {
		const level = { intensity: 0, recovery: 0, done: false };
		const { container, user } = await setupTracker([withLine(NOW, { level })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(button(dialog, "Custom")).toHaveAttribute("aria-expanded", "false");
		expect(pressed(dialog, "None")).toBe("true");
	});

	it("M-15: returning to the opening values and tapping Custom keeps other edits without writing", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const notes = within(dialog).getByRole("textbox", { name: "Notes" });
		await user.type(notes, "keep");
		await user.click(button(dialog, "Custom"));
		await user.type(field(dialog, "Intensity"), "4");
		await user.clear(field(dialog, "Intensity"));
		await user.click(button(dialog, "Custom"));
		expect(levelButton(dialog, "Medium")).toBeVisible();
		expect(notes).toHaveValue("keep");
		await settleIo();
		expect((await stored(NOW, SQUATS.id)).level).toBeNull();
	});

	it("M-15: with both inputs emptied, Custom keeps the stored level and brings it back", async () => {
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [PLAN], level: LOST_PLAN }),
		]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(within(dialog).queryByRole("button", { name: "None" })).toBeNull();
		await user.clear(field(dialog, "Intensity"));
		await user.clear(field(dialog, "Recovery"));
		const writes = countEntryWrites();
		const custom = button(dialog, "Custom (planned)");
		await user.click(custom);
		expect(button(dialog, "None")).toBeVisible();
		await user.click(custom);
		expect(field(dialog, "Intensity")).toHaveValue("7");
		expect(field(dialog, "Recovery")).toHaveValue("5");
		await pressDone(user, dialog);
		expect(writes).toHaveLength(0);
	});

	it("M-15: Custom saves its inputs and brings the levels back, and the modal stays open", async () => {
		const { container, user } = await setupTracker([withLine(PAST, { level: MEDIUM_LEVEL })]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(button(dialog, "Custom"));
		await setNumber(user, field(dialog, "Intensity"), "7");
		await user.clear(field(dialog, "Recovery"));
		await user.click(button(dialog, "Custom"));
		const custom = await within(dialog).findByRole("button", { name: "Custom (done)" });
		expect(custom).toHaveAttribute("aria-expanded", "false");
		expect(custom).toHaveFocus();
		expect(levelButton(dialog, "Medium")).toHaveAttribute("aria-pressed", "false");
		const level = { intensity: 7, recovery: 0, done: true };
		await waitFor(async () => expect((await stored(PAST, SQUATS.id)).level).toEqual(level));
		// The box that was left empty is saved as 0, and shows it
		await user.click(custom);
		expect(field(dialog, "Recovery")).toHaveValue("0");
		const writes = countEntryWrites();
		await user.click(custom);
		await pressDone(user, dialog);
		expect(writes).toHaveLength(0);
	});

	it("M-15: Custom also brings the levels back when an emptied box was 0 before", async () => {
		const calm = entryLevel({ levelId: "l-calm", intensity: 1, recovery: 0 });
		const { container, user } = await setupTracker([[PAST, YOGA.id, { level: calm }]]);
		const dialog = await openCell(user, container, PAST, ROW.yoga);
		await user.click(button(dialog, "Custom"));
		await user.clear(field(dialog, "Recovery"));
		await user.click(button(dialog, "Custom"));
		const custom = await within(dialog).findByRole("button", { name: "Custom (done)" });
		expect(custom).toHaveAttribute("aria-expanded", "false");
		await settleIo();
		expect(button(dialog, "None")).toBeVisible();
	});

	it("M-15: the arrows beside a box change it by 1, up to its limits", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(button(dialog, "Custom"));
		await user.click(button(dialog, "−1 Intensity")); // an empty box counts as 0
		expect(field(dialog, "Intensity")).toHaveValue("0");
		await user.click(button(dialog, "+1 Intensity"));
		expect(field(dialog, "Intensity")).toHaveValue("1");
		expect(within(dialog).getByText("Intensity 1")).toHaveAttribute("aria-live", "polite");
		await setNumber(user, field(dialog, "Recovery"), "14");
		await user.click(button(dialog, "+1 Recovery"));
		expect(field(dialog, "Recovery")).toHaveValue("14");
		expect(field(dialog, "Recovery")).toHaveFocus(); // the on-screen keyboard stays
		// Without the row of step buttons, the first tap can open the keyboard (M-31)
		expect(field(dialog, "Recovery")).toHaveAttribute("inputmode", "numeric");
		expect(within(dialog).queryByRole("group", { name: /^Change/ })).toBeNull();
		await pressDone(user, dialog);
		expect((await stored(PAST, SQUATS.id)).level).toEqual({
			intensity: 1,
			recovery: 14,
			done: true,
		});
	});

	it("M-15: Done writes custom values with other edits and closes", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(button(dialog, "Custom"));
		expect(within(dialog).queryByRole("button", { name: /^Medium/ })).toBeNull();
		await setNumber(user, field(dialog, "Intensity"), "7");
		await setNumber(user, field(dialog, "Recovery"), "5");
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "keep");
		await user.click(button(dialog, "Done"));
		await closed();
		expect(await stored(PAST, SQUATS.id)).toMatchObject({
			notes: "keep",
			level: { intensity: 7, recovery: 5, done: true },
		});
	});

	it("M-15: a custom level is planned on a future day and done today", async () => {
		const { container, user } = await setupTracker();

		let dialog = await openCell(user, container, FUTURE, ROW.squats);
		await user.click(button(dialog, "Custom"));
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Intensity" }), "4");
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Recovery" }), "2");
		await pressDone(user, dialog);
		await waitFor(async () => expect((await stored(FUTURE, SQUATS.id)).level.done).toBe(false));

		dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(dialog, "Custom"));
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Intensity" }), "4");
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Recovery" }), "2");
		await pressDone(user, dialog);
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).level.done).toBe(true));
	});

	it("M-15: a long press on Custom saves its inputs as planned, also unchanged ones", async () => {
		const level = { intensity: 4, recovery: 2, done: true };
		const { container, user } = await setupTracker([[NOW, SQUATS.id, { level }]]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		hold(button(dialog, "Custom (done)"));
		const custom = await within(dialog).findByRole("button", { name: "Custom (planned)" });
		expect(custom).toHaveAttribute("aria-expanded", "false"); // the levels are back, and the modal stays
		const level4 = { ...level, done: false };
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).level).toEqual(level4));

		await user.click(custom);
		await setNumber(user, field(dialog, "Intensity"), "5");
		hold(custom);
		await waitFor(async () =>
			expect((await stored(NOW, SQUATS.id)).level).toEqual({ ...level4, intensity: 5 })
		);
	});

	it("M-15, M-32: Custom with only zeros is level 0 when done, and no level when planned", async () => {
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [], level: MEDIUM_LEVEL, notes: "kept" }),
			withLine(FUTURE, { details: [], level: null, notes: "kept" }),
		]);
		const typeZeros = async (dialog) => {
			await user.click(button(dialog, /^Custom/));
			await setNumber(user, field(dialog, "Intensity"), "0");
			await setNumber(user, field(dialog, "Recovery"), "0");
		};
		let dialog = await openCell(user, container, NOW, ROW.squats);
		await typeZeros(dialog);
		await user.click(button(dialog, "Custom"));
		await waitFor(async () =>
			expect((await stored(NOW, SQUATS.id)).level).toEqual({
				intensity: 0,
				recovery: 0,
				done: true,
			})
		);
		expect(pressed(dialog, "None")).toBe("true");
		await user.click(button(dialog, "Custom"));
		hold(button(dialog, "Custom"));
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).level).toBeNull());
		await pressDone(user, dialog);

		dialog = await openCell(user, container, FUTURE, ROW.squats);
		await typeZeros(dialog);
		const writes = countEntryWrites();
		await pressDone(user, dialog);
		expect(writes).toHaveLength(0);
	});

	it("M-18, M-15: nothing is left to copy once Custom's zeros remove a planned level", async () => {
		const { container, user } = await setupTracker([[FUTURE, SQUATS.id, { level: CUSTOM_PLAN }]]);
		const dialog = await openCell(user, container, FUTURE, ROW.squats);
		expect(button(dialog, "Duplicate")).toBeEnabled();
		await setNumber(user, field(dialog, "Intensity"), "0");
		await setNumber(user, field(dialog, "Recovery"), "0");
		expect(button(dialog, "Duplicate")).toBeDisabled();
	});

	it("M-32, M-15: ticking the last plan leaves Custom's open inputs open and empty", async () => {
		const { container, user } = await setupTracker([withLine(NOW, { details: [PLAN] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(dialog, "Custom"));
		await user.click(done(lineItems(dialog)[0]));
		expect(button(dialog, "Custom")).toHaveAttribute("aria-expanded", "true");
		expect(field(dialog, "Intensity")).toHaveValue("");
	});

	it("M-16: the selected level's state is exposed to assistive tech", async () => {
		const planned = { ...MEDIUM_LEVEL, done: false };
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [], level: planned }),
			withLine(PAST, { details: [], level: MEDIUM_LEVEL }),
		]);

		let dialog = await openCell(user, container, NOW, ROW.squats);
		expect(pressed(dialog, "Medium")).toBe("mixed");
		expect(exposes(dialog, "Medium", "planned")).toBe(true);
		await pressDone(user, dialog);

		dialog = await openCell(user, container, PAST, ROW.squats);
		expect(pressed(dialog, "Medium")).toBe("true");
		expect(exposes(dialog, "Medium", "done")).toBe(true);
	});
});

describe("Entry modal: levels as snapshots (M-21)", () => {
	it("M-21: same-intensity levels aren't both selected (identity)", async () => {
		const { container, user } = await setupTracker([
			[PAST, TWINS.id, { level: entryLevel({ levelId: "l-b", intensity: 2, recovery: 1 }) }],
		]);
		const dialog = await openCell(user, container, PAST, ROW.twins);
		expect(pressed(dialog, "Steady B")).toBe("true");
		expect(pressed(dialog, "Steady A")).toBe("false");
	});

	it("M-21: tapping a level writes its identity and a copy of its values", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(levelButton(dialog, "Medium"));
		await closed();
		await waitFor(async () =>
			expect((await stored(PAST, SQUATS.id)).level).toEqual({
				levelId: "l-med",
				intensity: 2,
				recovery: 1,
				done: true,
			})
		);
	});

	it("M-21: editing a level leaves past entries; marked by identity", async () => {
		// The entry was saved when Hard was 3/2; the protocol's Hard has since become 5/4 (seeded below)
		const old = entryLevel({ levelId: "l-hard", intensity: 3, recovery: 2 });
		const edited = {
			...SQUATS,
			levels: [
				SQUATS.levels[0],
				SQUATS.levels[1],
				{ ...SQUATS.levels[2], intensity: 5, recovery: 4 },
			],
		};
		const { container, user } = await setupTracker(
			[withLine(PAST, { details: [], level: old })],
			[edited]
		);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		expect(pressed(dialog, "Hard")).toBe("true");
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "n");
		await pressDone(user, dialog);

		await waitFor(async () =>
			expect(await stored(PAST, SQUATS.id)).toMatchObject({ notes: "n", level: old })
		);
	});

	it("M-21: a lost level shows as Custom; Done keeps it", async () => {
		const gone = entryLevel({ levelId: "l-deleted", intensity: 4, recovery: 3, done: false });
		const { container, user } = await setupTracker([withLine(PAST, { details: [], level: gone })]);
		const dialog = await openCell(user, container, PAST, ROW.squats);

		expect(within(dialog).getByRole("spinbutton", { name: "Intensity" })).toHaveValue("4");
		expect(within(dialog).getByRole("spinbutton", { name: "Recovery" })).toHaveValue("3");
		expect(within(dialog).queryByRole("button", { name: /^Medium/ })).toBeNull();
		await pressDone(user, dialog);

		await settleIo();
		expect((await stored(PAST, SQUATS.id)).level).toEqual(gone);
	});

	it("M-21: a line keeps the values of a removed metric until the lines are edited", async () => {
		const old = line({ "m-sets": 3, "m-reps": 10, "m-old": 7 });
		const { container, user } = await setupTracker([withLine(NOW, { details: [old] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const [item] = lineItems(dialog);
		expect(within(item).getAllByRole("spinbutton")).toHaveLength(3); // sets, reps, kg: nothing for "m-old"
		// Another part, and an edit that was taken back
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "n");
		await user.type(field(item, "sets"), "1{Backspace}");
		await pressDone(user, dialog);
		expect(await stored(NOW, SQUATS.id)).toMatchObject({ notes: "n", details: [old] });

		const again = await openCell(user, container, NOW, ROW.squats);
		await setNumber(user, field(lineItems(again)[0], "sets"), "4");
		await pressDone(user, again);
		expect((await stored(NOW, SQUATS.id)).details[0].values).toEqual({ "m-sets": 4, "m-reps": 10 });
	});

	it("M-21: a new metric shows empty; only changed inputs are stored", async () => {
		const old = line({ "m-sets": 3 });
		const { container, user } = await setupTracker([withLine(NOW, { details: [old] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const [item] = lineItems(dialog);
		expect(field(item, "reps")).toHaveValue("");
		expect(field(item, "kg")).toHaveValue("");
		await pressDone(user, dialog);

		await settleIo();
		expect((await stored(NOW, SQUATS.id)).details[0].values).toEqual({ "m-sets": 3 });
	});

	it("M-21: a changed input is stored; tick then untick is unchanged", async () => {
		const old = line({ "m-mins": 5 });
		const { container, user } = await setupTracker([
			[NOW, STRETCH.id, { details: [old] }],
			[PAST, STRETCH.id, { details: [old] }],
		]);

		let dialog = await openCell(user, container, NOW, ROW.stretch);
		let [item] = lineItems(dialog);
		expect(within(item).getByRole("checkbox", { name: "warm" })).not.toBeChecked();
		await user.click(within(item).getByRole("checkbox", { name: "warm" }));
		await pressDone(user, dialog);
		await waitFor(async () =>
			expect((await stored(NOW, STRETCH.id)).details[0].values).toEqual({
				"m-mins": 5,
				"m-warm": true,
			})
		);

		dialog = await openCell(user, container, PAST, ROW.stretch);
		[item] = lineItems(dialog);
		await user.click(within(item).getByRole("checkbox", { name: "warm" }));
		await user.click(within(item).getByRole("checkbox", { name: "warm" }));
		await pressDone(user, dialog);
		await settleIo();
		expect((await stored(PAST, STRETCH.id)).details[0].values).toEqual({ "m-mins": 5 });
	});
});

describe("Entry modal: buttons", () => {
	it("M-17: a toast summarizes what was deleted; Undo restores the entry", async () => {
		const { container, user, seeded } = await setupTracker([
			withLine(NOW, { level: MEDIUM_LEVEL, notes: "felt strong" }),
		]);
		await clearCell(user, container, NOW, ROW.squats);

		const toast = await screen.findByRole("status");
		// A non-empty summary besides the buttons
		const summary = toast.cloneNode(true);
		for (const b of summary.querySelectorAll("button")) b.remove();
		expect(summary.textContent.trim()).not.toBe("");
		expect(within(toast).getByRole("button", { name: "Dismiss" })).toBeVisible();
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());

		await user.click(within(toast).getByRole("button", { name: "Undo" }));
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]));
	});

	describe("#416: Ctrl+Z for the toast's Undo", () => {
		const clear = async () => {
			const setup = await setupTracker([withLine(NOW)]);
			await clearCell(setup.user, setup.container, NOW, ROW.squats);
			await screen.findByRole("status");
			await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
			return setup;
		};
		const expectStillDeleted = async () => {
			await settleIo();
			expect(await stored(NOW, SQUATS.id)).toBeFalsy();
			expect(screen.getByRole("status")).toHaveTextContent("Ctrl+Z undoes it");
		};
		const press = (init) => fireEvent.keyDown(globalThis.document.body, init);

		it.each([
			["Ctrl+Z", { key: "z", code: "KeyZ", ctrlKey: true }],
			["Cmd+Z", { key: "z", code: "KeyZ", metaKey: true }],
			["Ctrl+Z on a German keyboard", { key: "z", code: "KeyY", ctrlKey: true }],
			["Ctrl+Z on a Russian keyboard", { key: "я", code: "KeyZ", ctrlKey: true }],
		])("M-17: %s undoes while the toast shows", async (_, init) => {
			const { seeded } = await clear();
			press(init);
			await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]));
			await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
		});

		it.each([
			["Z alone", { key: "z", code: "KeyZ" }],
			["Ctrl+Shift+Z", { key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true }],
			["a held Ctrl+Z", { key: "z", code: "KeyZ", ctrlKey: true, repeat: true }],
			["Ctrl+Y on a German keyboard", { key: "y", code: "KeyZ", ctrlKey: true }],
			["Ctrl+Ü where Z would be", { key: "ü", code: "KeyZ", ctrlKey: true }],
		])("M-17: %s doesn't", async (_, init) => {
			await clear();
			press(init);
			await expectStillDeleted();
		});

		it("M-17: Ctrl+Z in a text field doesn't", async () => {
			const { user } = await clear();
			const bar = screen.getByRole("region", { name: /^Quick actions: / });
			await user.click(within(bar).getByRole("button", { name: "Note" }));
			await user.click(within(bar).getByRole("textbox", { name: "Note" }));
			await user.keyboard("{Control>}z{/Control}");
			await expectStillDeleted();
		});

		it("M-17: Ctrl+Z anywhere in an open dialog doesn't", async () => {
			const { container, user } = await clear();
			const dialog = await openCell(user, container, NOW, ROW.stretch);
			button(dialog, "Done").focus();
			await user.keyboard("{Control>}z{/Control}");
			await expectStillDeleted();
		});
	});

	it("M-17: Dismiss closes the toast and the entry stays deleted", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		await clearCell(user, container, NOW, ROW.squats);
		const toast = await screen.findByRole("status");
		await user.click(within(toast).getByRole("button", { name: "Dismiss" }));
		expect(screen.queryByRole("status")).toBeNull();
		await settleIo();
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
	});

	it("M-17: the toast closes by itself after 10 seconds", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		// Only the clock and the timeouts are faked (the fake IndexedDB needs the rest); time still advances by itself
		vi.useRealTimers();
		vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(TODAY);
		await clearCell(user, container, NOW, ROW.squats);
		await screen.findByRole("status");

		await vi.advanceTimersByTimeAsync(8000);
		expect(screen.getByRole("status")).toBeVisible();
		await vi.advanceTimersByTimeAsync(3000);
		await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
	});

	it("M-17: the toast stays while the mouse is over it or the keyboard is in it", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		vi.useRealTimers();
		vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(TODAY);
		await clearCell(user, container, NOW, ROW.squats);
		const toast = await screen.findByRole("status");

		await user.hover(toast);
		await act(() => vi.advanceTimersByTimeAsync(15_000));
		expect(toast).toBeVisible();
		await user.unhover(toast);

		const undo = within(toast).getByRole("button", { name: "Undo" });
		for (let i = 0; i < 20 && globalThis.document.activeElement !== undo; i++) await user.tab();
		expect(undo).toHaveFocus();
		await act(() => vi.advanceTimersByTimeAsync(15_000));
		expect(toast).toBeVisible();

		await user.tab({ shift: true });
		await act(() => vi.advanceTimersByTimeAsync(11_000));
		await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
	});

	it("M-18, M-17, M-19: Duplicate and Move, disabled while the modal holds nothing; no Delete, Save or Cancel", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		let dialog = await openCell(user, container, NOW, ROW.squats);
		expect(button(dialog, "Duplicate")).toBeEnabled();
		expect(button(dialog, "Move")).toBeEnabled();
		for (const name of ["Delete", "Save", "Cancel"])
			expect(within(dialog).queryByRole("button", { name })).toBeNull();
		await pressDone(user, dialog);

		dialog = await openCell(user, container, NOW, ROW.stretch);
		expect(button(dialog, "Duplicate")).toBeDisabled();
		expect(button(dialog, "Move")).toBeDisabled();
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "n");
		expect(button(dialog, "Duplicate")).toBeEnabled();
		expect(button(dialog, "Move")).toBeEnabled();
	});

	it("M-20: Done stores the edits and closes the modal", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await setNumber(user, field(lineItems(dialog)[0], "sets"), "5");
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "saved");
		await pressDone(user, dialog);

		const saved = await stored(NOW, SQUATS.id);
		expect(saved.notes).toBe("saved");
		expect(saved.details[0].values["m-sets"]).toBe(5);
	});

	it("M-22, M-30: an empty cell that stays empty writes nothing", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await pressDone(user, dialog);

		await settleIo();
		expect(await entryRecords()).toEqual([]);
		expect(await entryChanges()).toEqual([]);
	});

	it("M-22: notes of only whitespace count as no notes", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.yoga);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "   ");
		await pressDone(user, dialog);

		await settleIo();
		expect(await entryRecords()).toEqual([]);
	});

	it("M-22: an entry that has become empty is deleted", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(lineItems(dialog)[0]).getByRole("button", { name: "Remove line 1" }));
		await pressDone(user, dialog);

		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
		const [record] = await entryRecords();
		expect(record.deleted).toBe(true);
	});

	it("M-22: removed metrics' values still count; entry deletable", async () => {
		const orphan = line({ "m-removed": 4 });
		const { container, user } = await setupTracker([withLine(NOW, { details: [orphan] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(within(dialog).getByText("Edit entry")).toBeVisible();
		await pressDone(user, dialog);
		await clearCell(user, container, NOW, ROW.squats);
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
	});
});

describe("Entry modal: review follow-ups (#162)", () => {
	it("M-21: an edited line drops removed metrics' values on every line, not only its own", async () => {
		const first = line({ "m-sets": 3, "m-old": 7 });
		const second = line({ "m-reps": 8, "m-old": 9 }, false);
		const { container, user } = await setupTracker([withLine(NOW, { details: [first, second] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(done(lineItems(dialog)[1]));
		await pressDone(user, dialog);
		expect((await stored(NOW, SQUATS.id)).details).toEqual([
			line({ "m-sets": 3 }),
			line({ "m-reps": 8 }),
		]);
	});

	it("M-17: opening the deleted entry's cell ends the toast, so Undo can't overwrite a new entry", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		await clearCell(user, container, NOW, ROW.squats);
		expect(await screen.findByRole("status")).toBeVisible();

		// Another cell leaves the toast
		const dialog = await openCell(user, container, PAST, ROW.squats);
		expect(screen.getByRole("status")).toBeVisible();
		await pressDone(user, dialog);

		// The deleted cell ends it
		await openCell(user, container, NOW, ROW.squats);
		expect(screen.queryByRole("status")).toBeNull();
	});

	it("M-22, M-18, M-28: an entry emptied on screen can't be duplicated, and Done says what was deleted", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(lineItems(dialog)[0]).getByRole("button", { name: "Remove line 1" }));
		expect(button(dialog, "Duplicate")).toBeDisabled();
		expect(button(dialog, "Move")).toBeDisabled();
		await pressDone(user, dialog);
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
		expect(screen.getByRole("status")).toHaveTextContent(
			"Deleted squats, Thu Dec 10 2026: 1 line."
		);
	});
});
