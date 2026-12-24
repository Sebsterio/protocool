// The steps of Cycle level (spec: tracker.md, T-21). The other functions: client/test/component/press-functions.test.jsx.
import { describe, expect, it } from "vitest";

import { cycleLevel } from "@/containers/tracker/press-functions.ts";

import { TARGET_X, entryData } from "./support/builders.ts";

const LIGHT = { levelId: "light", intensity: 1, recovery: 0 };
const HARD = { levelId: "hard", intensity: 3, recovery: 2 };
const CUSTOM = { intensity: 5, recovery: 5 };
const REMOVED = { levelId: "gone", intensity: 2, recovery: 2 };
const target = {
	levels: [
		{ id: "light", label: "Light", intensity: 1, recovery: 0 },
		{ id: "hard", label: "Hard", intensity: 3, recovery: 2 },
	],
};
const withLevel = (level: { intensity: number; recovery: number } | null, done = true) =>
	entryData("2026-12-10", TARGET_X, { notes: "kept", level: level && { ...level, done } });

describe("cycleLevel", () => {
	it.each(["today", "past"] as const)("T-21: on %s", (day) => {
		const step = (entry: ReturnType<typeof withLevel>) => cycleLevel(entry, target, day);
		expect(step(withLevel(null))).toEqual(withLevel(LIGHT));
		expect(step(withLevel(LIGHT))).toEqual(withLevel(HARD));
		expect(step(withLevel(HARD))).toEqual(withLevel(null));
		expect(step(withLevel(CUSTOM))).toEqual(withLevel(LIGHT));
		expect(step(withLevel(REMOVED))).toEqual(withLevel(LIGHT));
		for (const level of [LIGHT, HARD, CUSTOM, REMOVED])
			expect(step(withLevel(level, false))).toEqual(withLevel(level));
	});

	it("T-21: on a future day every level is planned", () => {
		const step = (entry: ReturnType<typeof withLevel>) => cycleLevel(entry, target, "future");
		expect(step(withLevel(null))).toEqual(withLevel(LIGHT, false));
		expect(step(withLevel(LIGHT, false))).toEqual(withLevel(HARD, false));
		expect(step(withLevel(HARD, false))).toEqual(withLevel(null));
		expect(step(withLevel(CUSTOM, false))).toEqual(withLevel(LIGHT, false));
	});

	it("T-21: a target without levels only has its planned level set to done", () => {
		const none = { levels: [] };
		expect(cycleLevel(withLevel(CUSTOM, false), none, "today")).toEqual(withLevel(CUSTOM));
		expect(cycleLevel(withLevel(CUSTOM), none, "today")).toBeNull();
		expect(cycleLevel(withLevel(null), none, "past")).toBeNull();
		expect(cycleLevel(withLevel(CUSTOM, false), none, "future")).toBeNull();
	});
});
