import { describe, expect, it } from "vitest";

import {
	cellName,
	getIntensity,
	getRecoveryLevelStyles,
	isSamePill,
	linesStateOf,
	shownLines,
} from "@/containers/tracker/components/pill/pill.utils";

it("T-8: a line says how many characters it has, dots included, up to the longest that the styles know", () => {
	const target = { metrics: ["sets", "reps", "kg"].map((id) => ({ id })) };
	const lengthOf = (sets, reps, kg) =>
		shownLines(target, { details: [{ done: true, values: { sets, reps, kg } }] }, 1).shown[0]
			.length;
	expect(lengthOf(3, 10, 20)).toBe(7);
	expect(lengthOf(10, 10, 10)).toBe(8);
	expect(lengthOf(99_999, 100, 100)).toBe(13);
	expect(lengthOf(99_999, 99_999, 100)).toBe(13);
});

describe("cellName", () => {
	const target = { name: "arms", metrics: ["sets", "reps", "kg"].map((id) => ({ id })) };
	const name = (parts) => cellName(target, "2026-12-10", parts && entry(parts));
	const prefix = "arms, Thu Dec 10 2026, ";
	const log = { done: true, values: { sets: 3, reps: 10, kg: 20 } };
	const plan = { done: false, values: { sets: 3, kg: 20 } };
	const entry = (parts) => ({ details: [], level: null, ...parts });

	it("T-10: names empty cells, and counts lines that have no text to show", () => {
		expect(name()).toBe(prefix + "empty");
		expect(cellName({ ...target, metrics: [] }, "2026-12-10", entry({ details: [plan] }))).toBe(
			prefix + "1 line"
		);
		expect(name({ notes: "remember" })).toBe(prefix + "note");
	});

	it("T-10, M-21: uses the level snapshot, visible lines and note presence", () => {
		expect(
			name({
				level: { done: true, intensity: 2, recovery: 4 },
				details: [log, plan],
				notes: "private",
			})
		).toBe(prefix + "done level, intensity 2, log 3·10·20, plan 3·?·20, note");
		expect(name({ level: { done: false, intensity: 0, recovery: 1 } })).toBe(
			prefix + "planned level, intensity 0"
		);
	});

	it("T-10, M-32: with only logs it has a done level", () => {
		expect(name({ details: [log] })).toBe(prefix + "done level, intensity 0, log 3·10·20");
		expect(name({ details: [log], level: { done: false, intensity: 2, recovery: 1 } })).toBe(
			prefix + "done level, intensity 2, log 3·10·20"
		);
	});

	it("T-10, T-8: counts lines beyond the first three", () => {
		const shown = prefix + "log 3·10·20, plan 3·?·20, log 3·10·20";
		expect(name({ details: [log, plan, log] })).toBe(shown);
		expect(name({ details: [log, plan, log, plan] })).toBe(shown + ", 1 more line");
		expect(name({ details: [log, plan, log, plan, log] })).toBe(shown + ", 2 more lines");
	});
});

describe("pill.utils", () => {
	it("getIntensity passes values below 3 through and caps the rest as the string '3'", () => {
		expect(getIntensity(0)).toBe(0);
		expect(getIntensity(2)).toBe(2);
		expect(getIntensity(3)).toBe("3");
		expect(getIntensity(7)).toBe("3");
	});

	it("T-23: a cell's lines are planned while any of them isn't done", () => {
		expect(linesStateOf({ details: [{ done: true }, { done: true }, { done: false }] })).toBe(
			"planned"
		);
		expect(linesStateOf({ details: [{ done: true }] })).toBe("done");
		expect(linesStateOf({ notes: "remember" })).toBe("done");
	});

	it("getRecoveryLevelStyles gives the CSS custom properties", () => {
		expect(getRecoveryLevelStyles({ initial: 5, today: 2, done: true, afterLevel: false })).toEqual(
			{
				"--background-width-multiplier": 5,
				"--background-pos-x-multiplier": 3,
			}
		);
	});
});

describe("isSamePill", () => {
	const press = () => {};
	const props = () => ({
		date: "2026-12-10",
		pressCell: press,
		isSelected: false,
		lineCount: 2,
		entry: {
			date: "2026-12-10",
			targetId: "arms",
			level: { levelId: "a", intensity: 2, recovery: 3, done: true },
			details: [{ done: true, values: { sets: 3 } }],
			notes: "note",
		},
		recoveryLevel: { today: 1, initial: 2, done: true, afterLevel: false },
	});
	const { entry, recoveryLevel } = props();

	it("#153: new objects with the same contents don't draw a cell again", () => {
		expect(isSamePill(props(), props())).toBe(true);
		const empty = { ...props(), entry: undefined, recoveryLevel: null };
		expect(isSamePill(empty, { ...empty })).toBe(true);
	});

	it.each([
		["the date", { date: "2026-12-11" }],
		["a press's function", { pressCell: () => {} }],
		["the selection", { isSelected: true }],
		["the room for lines", { lineCount: 1 }],
		["a prop that wasn't there", { isDisabled: true }],
		["no entry", { entry: undefined }],
		["the note", { entry: { ...entry, notes: undefined } }],
		["the level's state", { entry: { ...entry, level: { ...entry.level, done: false } } }],
		["no level", { entry: { ...entry, level: null } }],
		["a line's value", { entry: { ...entry, details: [{ done: true, values: { sets: 4 } }] } }],
		["a line's state", { entry: { ...entry, details: [{ done: false, values: { sets: 3 } }] } }],
		["no tail", { recoveryLevel: null }],
		["the tail's days", { recoveryLevel: { ...recoveryLevel, today: 2 } }],
		["the tail's length", { recoveryLevel: { ...recoveryLevel, initial: 3 } }],
		["the tail's state", { recoveryLevel: { ...recoveryLevel, done: false } }],
		["the tail's start", { recoveryLevel: { ...recoveryLevel, afterLevel: true } }],
	])("#153: %s draws it again", (_, change) => {
		expect(isSamePill(props(), { ...props(), ...change })).toBe(false);
	});
});
