import { describe, expect, it } from "vitest";

import {
	cellName,
	getIntensity,
	getRecoveryLevelStyles,
	linesStateOf,
} from "@/containers/tracker/components/pill/pill.utils";

describe("cellName", () => {
	const target = { name: "arms", metrics: ["sets", "reps", "kg"].map((id) => ({ id })) };
	const name = (entry) => cellName(target, "2026-12-10", entry);
	const prefix = "arms, Thu Dec 10 2026, ";
	const log = { done: true, values: { sets: 3, reps: 10, kg: 20 } };
	const plan = { done: false, values: { sets: 3, kg: 20 } };

	it("T-10: names empty cells, and counts lines that have no text to show", () => {
		expect(name()).toBe(prefix + "empty");
		expect(cellName({ ...target, metrics: [] }, "2026-12-10", { details: [log] })).toBe(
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
