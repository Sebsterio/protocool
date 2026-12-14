// The Entry modal (spec: tracker.md, M-1 to M-23). Written before the code (#160), to the accessible names of #160's
// brief; #162 built the modal.
import { screen, waitFor, within } from "@testing-library/react";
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
	entryChanges,
	entryLevel,
	entryRecords,
	fixToday,
	levelButton,
	line,
	lineItems,
	openCell,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";
import { countEntryWrites } from "./writes.js";

fixToday();

const button = (dialog, name) => within(dialog).getByRole("button", { name });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const cancel = async (user, dialog) => {
	await user.click(button(dialog, "Cancel"));
	await closed();
};
const save = async (user, dialog) => {
	await user.click(button(dialog, "Save"));
	await closed();
};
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
		await cancel(user, dialog);

		for (const row of [ROW.squats, ROW.yoga, ROW.plain]) {
			dialog = await openCell(user, container, NOW, row);
			expect(within(dialog).getByText("Edit entry")).toBeVisible();
			await cancel(user, dialog);
		}
	});

	it("M-2: the modal shows the target's name, the date and description", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(within(dialog).getByText("squats")).toBeVisible();
		expect(within(dialog).getByText("Barbell back squats")).toBeVisible();
		expect(dialog.textContent).toMatch(/\b(Dec(ember)?|12)\b/);
		expect(dialog.textContent).toMatch(/\b0?10\b/);
		await cancel(user, dialog);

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
		await save(user, dialog);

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
		// The box may cut the text, or Save may refuse it; either way no entry holds more than 1000 characters
		await user.click(button(dialog, "Save"));
		await settleIo();
		const notesStored = (await stored(NOW, YOGA.id))?.notes ?? "";
		expect(notesStored.length).toBeLessThanOrEqual(1000);
	});

	it("M-3: Notes belong to the entry, not to the target", async () => {
		const { container, user } = await setupTracker([withLine(NOW, { notes: "today only" })]);
		let dialog = await openCell(user, container, NOW, ROW.squats);
		expect(within(dialog).getByRole("textbox", { name: "Notes" })).toHaveValue("today only");
		await cancel(user, dialog);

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
		expect(field(log, "sets")).toHaveValue(3);
		expect(field(log, "reps")).toHaveValue(10);
		expect(field(log, "kg")).toHaveValue(20);
		expect(done(log)).toBeChecked();
		expect(field(plan, "sets")).toHaveValue(4);
		expect(field(plan, "kg")).toHaveValue(25);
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
		expect(field(item, "mins")).toHaveValue(5);
	});

	it("M-4: an emptied number box leaves the line without that value", async () => {
		const { container, user } = await setupTracker([withLine()]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const [item] = lineItems(dialog);
		await user.clear(field(item, "kg"));
		expect(field(item, "kg")).toHaveValue(null);
		await save(user, dialog);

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
		// The box may clamp the value, or Save may be refused; either way no entry holds a value outside 0-999
		const saveButton = button(dialog, "Save");
		if (!saveButton.disabled) await user.click(saveButton);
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
		await cancel(user, dialog);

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
		await save(user, dialog);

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
			await cancel(user, dialog);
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
		expect(field(existing, "sets")).toHaveValue(5);
		for (const item of [plan, log]) {
			expect(field(item, "sets")).toHaveValue(3);
			expect(field(item, "reps")).toHaveValue(10);
			expect(field(item, "kg")).toHaveValue(20);
		}
		expect(done(plan)).not.toBeChecked();
		expect(done(log)).toBeChecked();
		await save(user, dialog);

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
		expect(within(first).getByRole("button", { name: "Remove line 1" })).toHaveTextContent("×");
		expect(within(next).getByRole("button", { name: "Remove line 2" })).toHaveTextContent("×");
	});

	it("M-7: each line can be removed", async () => {
		const second = line({ "m-sets": 4, "m-reps": 8, "m-kg": 25 }, false);
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [SQUATS_LINE, second] }),
		]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(lineItems(dialog)[0]).getByRole("button", { name: "Remove line 1" }));
		expect(lineItems(dialog)).toHaveLength(1);
		expect(field(lineItems(dialog)[0], "sets")).toHaveValue(4);
		await save(user, dialog);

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
		await save(user, dialog); // untouched: still a plan
		await settleIo();
		expect((await stored(PAST, SQUATS.id)).details[0].done).toBe(false);

		dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(done(lineItems(dialog)[0]));
		await save(user, dialog);
		await waitFor(async () => expect((await stored(PAST, SQUATS.id)).details[0].done).toBe(true));
	});
});

describe("Entry modal: level", () => {
	it("M-10: the section lists the levels with recovery, and Custom", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const group = within(dialog).getByRole("group", { name: "Level" });
		const buttons = within(group).getAllByRole("button");

		expect(buttons).toHaveLength(4);
		["Light", "Medium", "Hard"].forEach((label, i) =>
			expect(buttons[i + 1].textContent.startsWith(label)).toBe(true)
		);
		expect(buttons[2]).toHaveTextContent("1"); // Medium: 1 day of recovery
		expect(buttons[3]).toHaveTextContent("2"); // Hard: 2 days
		expect(buttons[0]).toHaveTextContent("Custom");
	});

	it("M-10: a target with no levels shows only Custom", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.plain);
		const group = within(dialog).getByRole("group", { name: "Level" });
		const buttons = within(group).getAllByRole("button");
		expect(buttons).toHaveLength(1);
		expect(buttons[0]).toHaveTextContent("Custom");
	});

	it("M-11: selected level: planned half, done full, no Done box", async () => {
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
		await cancel(user, dialog);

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

	it("M-12: today a tap sets the level as the switch says", async () => {
		const { container, user } = await setupTracker();
		let dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(levelButton(dialog, "Light"));
		await closed();
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).level.done).toBe(true));

		dialog = await openCell(user, container, NOW, ROW.stretch);
		await user.click(within(dialog).getByRole("switch"));
		await user.click(levelButton(dialog, "Easy"));
		await closed();
		await waitFor(async () => expect((await stored(NOW, STRETCH.id)).level.done).toBe(false));
	});

	it("M-12: a level planned earlier stays planned; a tap logs it done", async () => {
		const planned = { ...MEDIUM_LEVEL, done: false };
		const { container, user } = await setupTracker([
			withLine(PAST, { details: [], level: planned }),
		]);

		let dialog = await openCell(user, container, PAST, ROW.squats);
		expect(pressed(dialog, "Medium")).toBe("mixed");
		await save(user, dialog);
		await settleIo();
		expect((await stored(PAST, SQUATS.id)).level).toEqual(planned);

		dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(levelButton(dialog, "Hard"));
		await closed();
		await waitFor(async () => expect((await stored(PAST, SQUATS.id)).level.done).toBe(true));
	});

	it("M-12: Save with the level untouched keeps its state, custom too", async () => {
		const custom = entryLevel({ intensity: 7, recovery: 5, done: false });
		const { container, user } = await setupTracker([
			withLine(PAST, { details: [], level: custom }),
		]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "edited");
		await save(user, dialog);

		await waitFor(async () =>
			expect(await stored(PAST, SQUATS.id)).toMatchObject({ notes: "edited", level: custom })
		);
		expect((await stored(PAST, SQUATS.id)).level).not.toHaveProperty("levelId");
	});

	it("M-13: today's cells only: the switch starts at Logging each open", async () => {
		const { container, user } = await setupTracker();

		let dialog = await openCell(user, container, NOW, ROW.squats);
		const group = within(dialog).getByRole("group", { name: "Level" });
		const toggle = within(group).getByRole("switch", { name: /Logging/ });
		expect(toggle).toHaveAttribute("aria-checked", "true");
		await user.click(toggle);
		expect(toggle).toHaveAttribute("aria-checked", "false");
		await cancel(user, dialog);

		dialog = await openCell(user, container, NOW, ROW.squats);
		expect(within(dialog).getByRole("switch")).toHaveAttribute("aria-checked", "true");
		await cancel(user, dialog);

		for (const offset of [PAST, FUTURE]) {
			dialog = await openCell(user, container, offset, ROW.squats);
			expect(within(dialog).queryByRole("switch")).toBeNull();
			await cancel(user, dialog);
		}
	});

	it("M-14: Clear level removes the level, saves and closes", async () => {
		const { container, user } = await setupTracker([withLine(PAST, { level: MEDIUM_LEVEL })]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(button(dialog, "Clear level"));
		await closed();
		await waitFor(async () =>
			expect(await stored(PAST, SQUATS.id)).toMatchObject({ level: null, details: [SQUATS_LINE] })
		);
	});

	it("M-14: Clear level shows only with a level; empty entry deleted", async () => {
		const { container, user } = await setupTracker([
			[PAST, YOGA.id, { level: entryLevel({ levelId: "l-calm", intensity: 1, recovery: 0 }) }],
			[NOW, YOGA.id, { details: [], level: null, notes: "no level here" }],
		]);

		let dialog = await openCell(user, container, NOW, ROW.yoga);
		expect(within(dialog).queryByRole("button", { name: "Clear level" })).toBeNull();
		expect(within(dialog).getByRole("textbox", { name: "Notes" })).toHaveValue("no level here");
		await cancel(user, dialog);

		dialog = await openCell(user, container, PAST, ROW.yoga);
		await user.click(button(dialog, "Clear level"));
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
			const { container, user } = await setupTracker([withLine(offset, { level })]);
			const dialog = await openCell(user, container, offset, ROW.squats);
			await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "edited");
			await user.click(button(dialog, "Mark done"));
			await closed();
			expect(await stored(offset, SQUATS.id)).toMatchObject({
				notes: "edited",
				details: [SQUATS_LINE],
			});
			expect((await stored(offset, SQUATS.id)).level).toEqual({ ...level, done: true });
		}
	);

	it("M-23, M-13: Mark done marks it done with the switch at Planning too", async () => {
		const { container, user } = await setupTracker([withLine(NOW, { level: CUSTOM_PLAN })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(dialog).getByRole("switch"));
		await user.click(button(dialog, "Mark done"));
		await closed();
		expect((await stored(NOW, SQUATS.id)).level).toEqual({ ...CUSTOM_PLAN, done: true });
	});

	it("#215: Mark done keeps the planned values, not what was typed in Custom", async () => {
		const { container, user } = await setupTracker([withLine(PAST, { level: CUSTOM_PLAN })]);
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
		const { container, user } = await setupTracker([withLine(offset, { level })]);
		const dialog = await openCell(user, container, offset, ROW.squats);
		expect(within(dialog).queryByRole("button", { name: "Mark done" })).toBeNull();
	});

	it.each([
		["custom", CUSTOM_PLAN],
		["lost", LOST_PLAN],
	])("M-11, M-16, M-21: Custom announces a %s level open and closed", async (_kind, plan) => {
		const { container, user } = await setupTracker([
			withLine(NOW, { level: plan }),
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
			await cancel(user, dialog);
		}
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
		expect(await entryChanges()).toEqual([]);
	});

	it("M-15, M-14: discard restores just the custom inputs and a double tap sets or clears no level", async () => {
		const { container, user } = await setupTracker([withLine(NOW, { level: LOST_PLAN })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "keep");
		expect(within(dialog).queryByRole("button", { name: "Clear level" })).toBeNull();
		await setNumber(user, field(dialog, "Intensity"), "1");
		await user.clear(field(dialog, "Recovery"));
		await user.click(button(dialog, "Discard custom level"));
		const custom = button(dialog, "Custom (planned)");
		expect(custom).toHaveFocus();
		const writes = countEntryWrites();
		await user.click(button(dialog, "Clear level"));
		await user.click(levelButton(dialog, "Medium"));
		await settleIo();
		expect(writes).toHaveLength(0);
		await user.click(custom);
		expect(field(dialog, "Intensity")).toHaveValue(7);
		expect(field(dialog, "Recovery")).toHaveValue(5);
		await save(user, dialog);
		expect(await stored(NOW, SQUATS.id)).toMatchObject({ notes: "keep", level: LOST_PLAN });
	});

	it.each(["Save", "Custom"])(
		"M-15: %s writes custom values with other edits and closes",
		async (action) => {
			const { container, user } = await setupTracker();
			const dialog = await openCell(user, container, PAST, ROW.squats);
			await user.click(button(dialog, "Custom"));
			expect(within(dialog).queryByRole("button", { name: /^Medium/ })).toBeNull();
			await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Intensity" }), "7");
			await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Recovery" }), "5");
			await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "keep");
			await user.click(button(dialog, action));
			await closed();
			expect((await stored(PAST, SQUATS.id)).notes).toBe("keep");

			await waitFor(async () =>
				expect((await stored(PAST, SQUATS.id)).level).toEqual({
					intensity: 7,
					recovery: 5,
					done: true,
				})
			);
		}
	);

	it("M-15: a custom level is planned in future, follows switch today", async () => {
		const { container, user } = await setupTracker();

		let dialog = await openCell(user, container, FUTURE, ROW.squats);
		await user.click(button(dialog, "Custom"));
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Intensity" }), "4");
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Recovery" }), "2");
		await save(user, dialog);
		await waitFor(async () => expect((await stored(FUTURE, SQUATS.id)).level.done).toBe(false));

		dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(dialog, "Custom"));
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Intensity" }), "4");
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Recovery" }), "2");
		await save(user, dialog);
		await waitFor(async () => expect((await stored(NOW, SQUATS.id)).level.done).toBe(true));

		dialog = await openCell(user, container, NOW, ROW.stretch);
		await user.click(within(dialog).getByRole("switch"));
		await user.click(button(dialog, "Custom"));
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Intensity" }), "4");
		await setNumber(user, within(dialog).getByRole("spinbutton", { name: "Recovery" }), "2");
		await save(user, dialog);
		await waitFor(async () => expect((await stored(NOW, STRETCH.id)).level.done).toBe(false));
	});

	it("M-16: selected level and switch are exposed to assistive tech", async () => {
		const planned = { ...MEDIUM_LEVEL, done: false };
		const { container, user } = await setupTracker([
			withLine(NOW, { details: [], level: planned }),
			withLine(PAST, { details: [], level: MEDIUM_LEVEL }),
		]);

		let dialog = await openCell(user, container, NOW, ROW.squats);
		expect(pressed(dialog, "Medium")).toBe("mixed");
		expect(exposes(dialog, "Medium", "planned")).toBe(true);
		expect(within(dialog).getByRole("switch")).toHaveAttribute("aria-checked", "true");
		await cancel(user, dialog);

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
		await save(user, dialog);

		await waitFor(async () =>
			expect(await stored(PAST, SQUATS.id)).toMatchObject({ notes: "n", level: old })
		);
	});

	it("M-21: a lost level shows as Custom; unchanged Save keeps it", async () => {
		const gone = entryLevel({ levelId: "l-deleted", intensity: 4, recovery: 3, done: false });
		const { container, user } = await setupTracker([withLine(PAST, { details: [], level: gone })]);
		const dialog = await openCell(user, container, PAST, ROW.squats);

		expect(within(dialog).getByRole("spinbutton", { name: "Intensity" })).toHaveValue(4);
		expect(within(dialog).getByRole("spinbutton", { name: "Recovery" })).toHaveValue(3);
		expect(within(dialog).queryByRole("button", { name: /^Medium/ })).toBeNull();
		await save(user, dialog);

		await settleIo();
		expect((await stored(PAST, SQUATS.id)).level).toEqual(gone);
	});

	it("M-21: a line keeps removed metric values; Save writes current", async () => {
		const old = line({ "m-sets": 3, "m-reps": 10, "m-old": 7 });
		const { container, user } = await setupTracker([withLine(NOW, { details: [old] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const [item] = lineItems(dialog);
		expect(within(item).getAllByRole("spinbutton")).toHaveLength(3); // sets, reps, kg: nothing for "m-old"
		await user.click(button(dialog, "Cancel"));
		await closed();
		expect((await stored(NOW, SQUATS.id)).details[0].values).toEqual(old.values); // Cancel changed nothing

		const again = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(again, "Save"));
		await closed();
		await waitFor(async () =>
			expect((await stored(NOW, SQUATS.id)).details[0].values).toEqual({
				"m-sets": 3,
				"m-reps": 10,
			})
		);
	});

	it("M-21: a new metric shows empty; Save stores changed inputs only", async () => {
		const old = line({ "m-sets": 3 });
		const { container, user } = await setupTracker([withLine(NOW, { details: [old] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const [item] = lineItems(dialog);
		expect(field(item, "reps")).toHaveValue(null);
		expect(field(item, "kg")).toHaveValue(null);
		await save(user, dialog);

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
		await save(user, dialog);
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
		await save(user, dialog);
		await settleIo();
		expect((await stored(PAST, STRETCH.id)).details[0].values).toEqual({ "m-mins": 5 });
	});
});

describe("Entry modal: buttons", () => {
	it("M-17: Delete removes the entry at once, without confirmation", async () => {
		const { container, user } = await setupTracker([withLine(NOW, { notes: "gone soon" })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(dialog, "Delete"));
		await closed();

		expect(screen.queryByRole("alertdialog")).toBeNull();
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
	});

	it("M-17: Delete is disabled for an empty cell", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(button(dialog, "Delete")).toBeDisabled();
		expect(button(dialog, "Duplicate")).toBeDisabled();
	});

	it("M-17: a toast summarizes what was deleted; Undo restores the entry", async () => {
		const { container, user, seeded } = await setupTracker([
			withLine(NOW, { level: MEDIUM_LEVEL, notes: "felt strong" }),
		]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(dialog, "Delete"));
		await closed();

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

	it("M-17: Dismiss closes the toast and the entry stays deleted", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(dialog, "Delete"));
		const toast = await screen.findByRole("status");
		await user.click(within(toast).getByRole("button", { name: "Dismiss" }));
		expect(screen.queryByRole("status")).toBeNull();
		await settleIo();
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
	});

	it("M-17: the toast closes by itself after 10 seconds", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		// Only the clock and the timeouts are faked (the fake IndexedDB needs the rest); time still advances by itself
		vi.useRealTimers();
		vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(TODAY);
		await user.click(button(dialog, "Delete"));
		await screen.findByRole("status");

		await vi.advanceTimersByTimeAsync(8000);
		expect(screen.getByRole("status")).toBeVisible();
		await vi.advanceTimersByTimeAsync(3000);
		await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
	});

	it("M-18: Duplicate is enabled for a filled cell, disabled for empty", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		let dialog = await openCell(user, container, NOW, ROW.squats);
		expect(button(dialog, "Duplicate")).toBeEnabled();
		expect(button(dialog, "Delete")).toBeEnabled();
		await cancel(user, dialog);

		dialog = await openCell(user, container, NOW, ROW.stretch);
		expect(button(dialog, "Duplicate")).toBeDisabled();
	});

	it("M-19: Cancel closes the modal and discards the edits", async () => {
		const { container, user, seeded } = await setupTracker([withLine(NOW, { notes: "before" })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), " after");
		await cancel(user, dialog);

		await settleIo();
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
	});

	it("M-20: Save saves the edits and closes the modal", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await setNumber(user, field(lineItems(dialog)[0], "sets"), "5");
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "saved");
		await save(user, dialog);

		await waitFor(async () => {
			const saved = await stored(NOW, SQUATS.id);
			expect(saved.notes).toBe("saved");
			expect(saved.details[0].values["m-sets"]).toBe(5);
		});
	});

	it("M-22: Save on an empty cell writes nothing", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await save(user, dialog);

		await settleIo();
		expect(await entryRecords()).toEqual([]);
		expect(await entryChanges()).toEqual([]);
	});

	it("M-22: notes of only whitespace count as no notes", async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.yoga);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "   ");
		await save(user, dialog);

		await settleIo();
		expect(await entryRecords()).toEqual([]);
	});

	it("M-22: saving an entry that has become empty deletes it", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(lineItems(dialog)[0]).getByRole("button", { name: "Remove line 1" }));
		await save(user, dialog);

		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
		const [record] = await entryRecords();
		expect(record.deleted).toBe(true);
	});

	it("M-22: removed metrics' values still count; entry deletable", async () => {
		const orphan = line({ "m-removed": 4 });
		const { container, user } = await setupTracker([withLine(NOW, { details: [orphan] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		expect(within(dialog).getByText("Edit entry")).toBeVisible();
		await user.click(button(dialog, "Delete"));
		await closed();
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
	});
});

describe("Entry modal: review follow-ups (#162)", () => {
	it("M-21: Save drops removed metrics' values on every line, not only the first", async () => {
		const first = line({ "m-sets": 3, "m-old": 7 });
		const second = line({ "m-reps": 8, "m-old": 9 }, false);
		const { container, user } = await setupTracker([withLine(NOW, { details: [first, second] })]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await save(user, dialog);

		await waitFor(async () =>
			expect((await stored(NOW, SQUATS.id)).details).toEqual([
				line({ "m-sets": 3 }),
				line({ "m-reps": 8 }, false),
			])
		);
	});

	it("M-17: opening the deleted entry's cell ends the toast, so Undo can't overwrite a new entry", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		let dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(dialog, "Delete"));
		await closed();
		expect(await screen.findByRole("status")).toBeVisible();

		// Another cell leaves the toast
		dialog = await openCell(user, container, PAST, ROW.squats);
		expect(screen.getByRole("status")).toBeVisible();
		await cancel(user, dialog);

		// The deleted cell ends it
		await openCell(user, container, NOW, ROW.squats);
		expect(screen.queryByRole("status")).toBeNull();
	});

	it("M-22: Duplicate on an entry emptied on screen deletes it and starts no pick", async () => {
		const { container, user } = await setupTracker([withLine(NOW)]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(within(lineItems(dialog)[0]).getByRole("button", { name: "Remove line 1" }));
		await user.click(button(dialog, "Duplicate"));
		await closed();

		expect(screen.queryByText("Pick a day to copy to")).toBeNull();
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
	});
});
