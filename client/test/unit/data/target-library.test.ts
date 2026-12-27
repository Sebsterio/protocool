// The target library (P-39): its data is what the sync accepts, and what its search finds.
import { TARGET_LIBRARY, searchLibrary, targetFromLibrary } from "@/data/target-library.ts";
import type { LibraryCategory } from "@/data/target-library.ts";
import { DATA_LIMITS, ProtocolData } from "@app/shared";
import { describe, expect, it } from "vitest";

import { loadTargetIcons } from "@/containers/pages.ts";

import { UNKNOWN_ICON, toSvgSet } from "@/assets/icons/target-icons.ts";

const targetsOf = (categories: LibraryCategory[]) =>
	categories.flatMap(({ sections }) => sections.flatMap(({ targets }) => targets));
const all = targetsOf(TARGET_LIBRARY);
const found = (search: string, category: string | null = null) =>
	targetsOf(searchLibrary(search, category)).map(({ name }) => name);

describe("the target library", () => {
	it("P-39: has its categories in order", () => {
		expect(TARGET_LIBRARY.map(({ name }) => name)).toEqual([
			"Body",
			"Strength",
			"Cardio",
			"Sports",
			"Mobility and care",
			"Rest and recovery",
		]);
	});

	it("P-39: every target is valid in a protocol, and its key and name are unique", () => {
		for (let i = 0; i < all.length; i += DATA_LIMITS.targets) {
			const targets = all.slice(i, i + DATA_LIMITS.targets).map(targetFromLibrary);
			const data = { name: "All", description: "", targets, sources: [] };
			expect(ProtocolData.safeParse(data).error).toBeUndefined();
		}
		expect(new Set(all.map(({ key }) => key)).size).toBe(all.length);
		expect(new Set(all.map(({ name }) => name.toLowerCase())).size).toBe(all.length);
	});

	it.each(["silhouette", "anatomic", "contour"] as const)(
		"P-39, A-32: every target has a %s icon in both bodies, and every icon a target",
		async (style) => {
			const keys = all.map(({ key }) => key).sort();
			for (const { starter, rest } of Object.values(loadTargetIcons[style])) {
				const files = [(await starter()).default, (await rest()).default];
				const found = files.flatMap((part) => toSvgSet(part, UNKNOWN_ICON).keys);
				// Sorted, not a set: an icon in both files would load twice
				expect(found.sort()).toEqual(keys);
			}
		}
	);

	it("P-39: an added target has the library's values, and new ids each time", () => {
		const cycling = all.find(({ key }) => key === "cycling")!;
		const [first, second] = [targetFromLibrary(cycling), targetFromLibrary(cycling)];
		expect(first).toMatchObject({ name: "Cycling", icon: "cycling" });
		expect(first.metrics.map(({ label }) => label)).toEqual(["mins", "km"]);
		expect(first.levels.map(({ label }) => label)).toEqual(["Light", "Medium", "Hard"]);
		expect(second.id).not.toBe(first.id);
		expect(second.metrics[0]!.id).not.toBe(first.metrics[0]!.id);
	});

	it("P-39: searches names and sections by the start of their words, and else descriptions", () => {
		expect(found("PULL up")).toEqual(["Pull-up", "Scapular pull-up"]);
		expect(found("squat")).toEqual(["Squat", "Pistol squat"]);
		expect(found("pushup")).toEqual(["Push-up", "Handstand push-up"]);
		expect(found("deltoid")).toEqual(["Shoulders", "Front delts", "Side delts", "Rear delts"]);
		expect(found("isometric plank")).toEqual(["Plank", "Side plank"]);
		expect(found("no such thing")).toEqual([]);
		expect(found(" ")).toHaveLength(all.length);
	});

	it.each([
		["squats", ["Squat", "Pistol squat"]],
		["push-ups", ["Push-up", "Handstand push-up"]],
		["pushups", ["Push-up", "Handstand push-up"]],
		["lunges", ["Lunge"]],
		["bench presses", ["Bench press"]],
	])("P-39: the plural %s finds %j", (search, names) => {
		expect(found(search)).toEqual(names);
	});

	it("P-39: searches within a category", () => {
		expect(found("row", "Cardio")).toEqual(["Rowing"]);
		expect(found("", "Rest and recovery")).toHaveLength(8);
	});
});
