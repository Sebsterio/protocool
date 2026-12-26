// M4 step 10 (#96), moved to the entry model of ADR 0032 (#161): the pure helpers the tracker needs. The recovery tail
// reads the entry's level snapshot (M-21), never the protocol's levels. The tail's precedence (T-9) is in entry-model.test.ts.
// The cell's text: formatLine, one line's values in T-8's format (#162 shows each line, logs and plans apart).
//
// Contract these tests fix: @/data/entry-utils.ts, all pure
//   getRecoveryLevel(date: "YYYY-MM-DD", entries: EntryData[], lookbackDays: number): { today, initial, done, afterLevel } | null
//       `entries` are one target's entries (any dates). Looks at the days 1..lookbackDays before `date`; an entry `i` days
//       back with a level of recovery r leaves r - i + 1 days of recovery today. Done beats planned, then the most days left,
//       then the most recent entry; `initial` is that level's recovery. Null when the entry on `date` has a level, or when
//       no day leaves any recovery. An entry with level null casts nothing.
//   recoveryTailDays(target, entries: EntryData[]): number     max(the levels' recovery, largest level.recovery among entries); 0 for none
import { copyEntry, formatLine, getRecoveryLevel, recoveryTailDays } from "@/data/entry-utils.ts";
import { describe, expect, it } from "vitest";

import { TARGET_X, TARGET_Y, entryData, entryLevel, line, target } from "../support/builders.ts";

/** An entry of TARGET_X with a done level of the given recovery. */
const entry = (date: string, recovery: number, done = true) =>
	entryData(date, TARGET_X, { details: [], level: entryLevel(2, recovery, done) });

describe("getRecoveryLevel", () => {
	it("T-7: is null without entries", () => {
		expect(getRecoveryLevel("2026-12-04", [], 5)).toBeNull();
	});

	it("T-7: yesterday's entry with recovery 3 leaves 3 days of recovery today", () => {
		expect(getRecoveryLevel("2026-12-04", [entry("2026-12-03", 3)], 3)).toMatchObject({
			today: 3,
			initial: 3,
			done: true,
		});
	});

	it("T-7: the recovery shrinks by a day for every day back", () => {
		expect(getRecoveryLevel("2026-12-04", [entry("2026-12-02", 3)], 3)).toMatchObject({
			today: 2,
			initial: 3,
			done: true,
		});
		expect(getRecoveryLevel("2026-12-04", [entry("2026-12-01", 3)], 3)).toMatchObject({
			today: 1,
			initial: 3,
			done: true,
		});
	});

	it("T-7: is null once the recovery is used up", () => {
		expect(getRecoveryLevel("2026-12-04", [entry("2026-11-30", 3)], 4)).toBeNull();
	});

	it("T-7: is null for a level without recovery", () => {
		expect(getRecoveryLevel("2026-12-04", [entry("2026-12-03", 0)], 3)).toBeNull();
	});

	it("does not look further back than the look-back days", () => {
		expect(getRecoveryLevel("2026-12-04", [entry("2026-12-01", 14)], 2)).toBeNull();
	});

	it("T-9: ignores the level of later days, and an entry of the day itself that has no level", () => {
		const sameDayNoLevel = entryData("2026-12-04", TARGET_X, { details: [], level: null });
		expect(getRecoveryLevel("2026-12-04", [sameDayNoLevel, entry("2026-12-05", 5)], 5)).toBeNull();
		// Only the earlier tail casts
		expect(
			getRecoveryLevel(
				"2026-12-04",
				[sameDayNoLevel, entry("2026-12-05", 5), entry("2026-12-03", 2)],
				5
			)
		).toMatchObject({ today: 2, initial: 2, done: true });
	});

	it("T-9: a cell with its own level shows no tail", () => {
		expect(
			getRecoveryLevel("2026-12-04", [entry("2026-12-04", 5), entry("2026-12-03", 5)], 5)
		).toBeNull();
	});

	it("T-7: a planned level casts a planned tail", () => {
		expect(getRecoveryLevel("2026-12-04", [entry("2026-12-03", 3, false)], 3)).toMatchObject({
			today: 3,
			initial: 3,
			done: false,
		});
	});

	it("M-21, T-7: reads the entry's snapshot, whatever the levelId names", () => {
		const snapshot = entryData("2026-12-03", TARGET_X, {
			details: [],
			level: entryLevel(2, 3, true, "l-deleted"),
		});
		expect(getRecoveryLevel("2026-12-04", [snapshot], 3)).toMatchObject({
			today: 3,
			initial: 3,
			done: true,
		});
	});

	it("T-7: an entry with level null casts nothing", () => {
		const plain = entryData("2026-12-03", TARGET_X, { level: null });
		expect(getRecoveryLevel("2026-12-04", [plain], 3)).toBeNull();
	});

	it("T-9: takes the entry that leaves the most recovery", () => {
		const entries = [entry("2026-12-03", 1), entry("2026-12-01", 5)]; // 1 left from yesterday, 3 left from 3 days ago
		expect(getRecoveryLevel("2026-12-04", entries, 5)).toMatchObject({
			today: 3,
			initial: 5,
			done: true,
		});
	});

	it("T-9: on a tie the most recent entry wins", () => {
		const entries = [entry("2026-12-03", 2), entry("2026-12-02", 3)]; // both leave 2
		expect(getRecoveryLevel("2026-12-04", entries, 3)).toMatchObject({
			today: 2,
			initial: 2,
			done: true,
		});
	});

	it("counts calendar days across a month boundary", () => {
		expect(getRecoveryLevel("2026-03-02", [entry("2026-02-28", 3)], 3)).toMatchObject({
			today: 2,
			initial: 3,
			done: true,
		});
	});
});

describe("recoveryTailDays", () => {
	const arms = target(TARGET_X, "Arms"); // levels' recovery 0 and 2

	it("is the largest level recovery", () => {
		expect(recoveryTailDays(arms, [])).toBe(2);
	});

	it("is the largest recovery of an entry's level when that is more", () => {
		expect(recoveryTailDays(arms, [entry("2026-12-01", 7), entry("2026-12-02", 3)])).toBe(7);
	});

	it("is 0 for a target with no levels and no entries", () => {
		expect(recoveryTailDays(target(TARGET_X, "Binary", { levels: [] }), [])).toBe(0);
	});

	it("an entry with level null adds nothing", () => {
		const plain = entryData("2026-12-01", TARGET_X, { level: null });
		expect(recoveryTailDays(target(TARGET_X, "Binary", { levels: [] }), [plain])).toBe(0);
		expect(recoveryTailDays(arms, [plain])).toBe(2);
	});
});

describe("formatLine", () => {
	const metrics = [
		{ id: "m-sets", label: "sets", type: "number" as const, default: 3 },
		{ id: "m-reps", label: "reps", type: "number" as const, default: 10 },
		{ id: "m-warm", label: "warm", type: "checkbox" as const, default: false },
	];

	it("T-8: joins the values with a dot", () => {
		expect(
			formatLine(line(true, { "m-sets": 3, "m-reps": 10 }), { metrics: metrics.slice(0, 2) })
		).toBe("3·10");
	});

	it("T-8: shows checkboxes as Y or N", () => {
		expect(
			formatLine(line(true, { "m-sets": 3, "m-warm": true }), {
				metrics: [metrics[0]!, metrics[2]!],
			})
		).toBe("3·Y");
		expect(
			formatLine(line(true, { "m-sets": 3, "m-warm": false }), {
				metrics: [metrics[0]!, metrics[2]!],
			})
		).toBe("3·N");
	});

	it("T-8: follows the metrics' order, not the order of the line's keys", () => {
		expect(formatLine(line(true, { "m-warm": true, "m-reps": 8, "m-sets": 4 }), { metrics })).toBe(
			"4·8·Y"
		);
	});

	it("T-8: does not show the value of a removed metric", () => {
		expect(
			formatLine(line(true, { "m-sets": 4, "m-gone": 99, "m-reps": 8 }), {
				metrics: metrics.slice(0, 2),
			})
		).toBe("4·8");
		// ... while a current metric's missing value shows as "?"
		expect(formatLine(line(true, { "m-gone": 99 }), { metrics })).toBe("?·?·?");
		expect(formatLine(line(true, { "m-gone": 99 }), { metrics: [] })).toBe("");
	});

	it("T-8: a value the line doesn't have shows as ?", () => {
		expect(formatLine(line(true, { "m-sets": 3, "m-warm": true }), { metrics })).toBe("3·?·Y");
	});

	it("T-8: a plan reads like a log", () => {
		expect(
			formatLine(line(false, { "m-sets": 4, "m-reps": 8 }), { metrics: metrics.slice(0, 2) })
		).toBe("4·8");
	});
});

describe("copyEntry", () => {
	const num = (id: string, label: string) => ({ id, label, type: "number" as const, default: 1 });
	const box = (id: string, label: string) => ({
		id,
		label,
		type: "checkbox" as const,
		default: false,
	});
	const large = (id: string, label: string) => ({
		id,
		label,
		type: "large-number" as const,
		default: 100,
	});
	type Metrics = ReturnType<typeof num | typeof box | typeof large>[];
	/** The copy of lines with `values` from a target with the metrics `from` to another one with `to`. */
	const copy = (from: Metrics, to: Metrics, ...values: Parameters<typeof line>[1][]) =>
		copyEntry(
			{
				target: target(TARGET_X, "Source", { metrics: from }),
				entry: entryData("2026-12-01", TARGET_X, { details: values.map((v) => line(true, v)) }),
			},
			target(TARGET_Y, "Destination", { metrics: to })
		);
	const valuesOf = ({ details }: ReturnType<typeof copy>) => details.map((l) => l.values);

	it("D-2: a number and a large number count as the same type", () => {
		const copied = copy(
			[num("a", "m"), large("b", "steps")],
			[large("x", "m"), num("y", "steps")],
			{
				a: 400,
				b: 12_000,
			}
		);
		expect(valuesOf(copied)).toEqual([{ x: 400, y: 12_000 }]);
		expect(copied.skipped).toEqual([]);
	});

	it("D-2: a value goes to the metric with the same label, whatever its case, id and place", () => {
		const copied = copy(
			[num("a", "Reps"), box("b", "warm-up")],
			[box("x", "Warm-Up"), num("a", "kg"), num("y", "REPS")],
			{ a: 8, b: true },
			{ a: 0, b: false }
		);
		expect(valuesOf(copied)).toEqual([
			{ y: 8, x: true },
			{ y: 0, x: false },
		]);
		expect(copied.skipped).toEqual([]);
	});

	it.each([
		["the same label with another type", [box("a", "reps")]],
		["no such label, though the same id", [num("a", "repetitions")]],
	])("D-2, D-6: a value is skipped and counted: %s", (_, to) => {
		const copied = copy([num("a", "reps")], to, { a: 8 }, {}, { a: 6 });
		expect(valuesOf(copied)).toEqual([{}, {}, {}]);
		expect(copied.skipped).toEqual([{ label: "reps", count: 2 }]);
	});

	it("D-2, D-6: an unticked checkbox's value counts, and a metric that no line has a value for doesn't", () => {
		const from = [box("a", "warm-up"), num("b", "kg")];
		expect(copy(from, [num("c", "sets")], { a: false }).skipped).toEqual([
			{ label: "warm-up", count: 1 },
		]);
	});

	it("#216: labels that differ only in case keep their own values, and none is overwritten", () => {
		const from = [num("a", "reps"), num("b", "Reps")];
		expect(valuesOf(copy(from, [num("x", "Reps"), num("y", "reps")], { a: 1, b: 2 }))).toEqual([
			{ x: 2, y: 1 },
		]);
		const one = copy(from, [num("x", "REPS")], { a: 1, b: 2 });
		expect(valuesOf(one)).toEqual([{ x: 1 }]);
		expect(one.skipped).toEqual([{ label: "Reps", count: 1 }]);
	});

	it("#216: a destination without metrics gets no lines, which it couldn't show", () => {
		const copied = copy([num("a", "reps")], [], { a: 8 });
		expect(copied.details).toEqual([]);
		expect(copied.skipped).toEqual([{ label: "reps", count: 1 }]);
	});

	it("D-2: the lines' states, the level as recorded and the notes stay", () => {
		const entry = entryData("2026-12-01", TARGET_X, {
			details: [line(true), line(false)],
			level: entryLevel(4, 3, false, "l-hard"),
			notes: "Heavy day",
		});
		const copied = copyEntry({ target: target(TARGET_X), entry }, target(TARGET_Y, "Legs"));
		expect(copied).toMatchObject({
			details: entry.details,
			level: entry.level,
			notes: "Heavy day",
			skipped: [],
		});
	});

	it("D-2: in the source's own row, nothing is matched or skipped", () => {
		const entry = entryData("2026-12-01", TARGET_X, { details: [line(true, { a: 1 })] });
		const source = { target: target(TARGET_X, "Source", { metrics: [num("a", "reps")] }), entry };
		// Renamed in another tab since
		const renamed = target(TARGET_X, "Source", { metrics: [num("a", "repetitions")] });
		expect(copyEntry(source, renamed)).toMatchObject({ details: entry.details, skipped: [] });
	});
});
