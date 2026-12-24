// The numbers beside the statistics' charts (#30: the design shows round ones).
import { expect, it } from "vitest";

import { formatTick, scaleAround, scaleFromZero } from "@/containers/statistics/components/scale";

it.each([
	[0, 2],
	[2, 2],
	[3, 4],
	[7, 10],
	[41, 50],
	[45, 50],
	[2001, 4000],
])("#30: bars up to %d end at %d", (highest, top) => {
	expect(scaleFromZero(highest)).toEqual({ step: top / 2, top });
});

it.each([
	[[35, 46], 30, 10],
	[[1, 3], 1, 1],
	[[20], 19, 1],
	[[0.5], 0, 1],
	[[1, 999], 0, 500],
	[[19, 21, 40], 0, 20],
	[[], 0, 1],
])("#30: a line through %j starts at %d, in steps of %d", (values, base, step) => {
	const scale = scaleAround(values);
	expect(scale).toEqual({ base, step });
	for (const value of values) {
		expect(value).toBeGreaterThanOrEqual(scale.base);
		expect(value).toBeLessThanOrEqual(scale.base + 2 * scale.step);
	}
});

it("#30: large numbers are shortened", () => {
	expect([2000, 25_000, 250_000, 20_000_000].map(formatTick)).toEqual([
		"2,000",
		"25,000",
		"250K",
		"20M",
	]);
});
