// The statistics' calculations. Today is Wednesday 2026-12-23 unless a test says otherwise.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
	entriesOfProtocol,
	getHighest,
	getPlansCompleted,
	getStreak,
	getVolume,
	numberMetrics,
} from "@/containers/statistics/statistics.utils";
import { daysBetween } from "@/utils/date";

const TODAY = "2026-12-23";
const metric = (id, type = "number") => ({ id, label: id, type });
const chest = {
	id: "chest",
	name: "chest",
	metrics: [metric("sets"), metric("reps"), metric("kg"), metric("warm", "checkbox")],
};

const line = (sets, reps, kg, done = true) => {
	const values = { sets, reps, kg };
	for (const key of Object.keys(values)) if (values[key] === undefined) delete values[key];
	return { done, values };
};
const log = line(1, 10, 20);
const plan = { ...log, done: false };
const entry = (date, details, level = null, targetId = "chest") => ({
	date,
	targetId,
	details,
	level,
});
const level = (recovery, done = true) => ({ intensity: 2, recovery, done });

describe("getStreak", () => {
	const streakOf = (...entries) => getStreak(entries, TODAY);

	it("S-3: counts a day with a log, with a done level, and a recovery day of a done level", () => {
		const { current } = streakOf(
			entry("2026-12-19", [log]),
			entry("2026-12-20", [], level(2)),
			entry("2026-12-23", [log])
		);
		expect(current).toEqual({ from: "2026-12-19", to: "2026-12-23", days: 5 });
	});

	it("S-3: a day with none of these ends it, also when only a plan or a note is on it", () => {
		const { current, longest } = streakOf(
			entry("2026-12-18", [log]),
			entry("2026-12-19", [log]),
			entry("2026-12-20", [log]),
			{ ...entry("2026-12-21", [plan]), notes: "Ill" },
			entry("2026-12-22", [log])
		);
		expect(current).toEqual({ from: "2026-12-22", to: "2026-12-22", days: 1 });
		expect(longest).toEqual({ from: "2026-12-18", to: "2026-12-20", days: 3 });
	});

	it("S-12: a planned level and its recovery don't count", () => {
		expect(streakOf(entry("2026-12-22", [], level(3, false)))).toMatchObject({
			current: null,
			longest: null,
		});
	});

	it("S-3, M-32: a level is also done when all of its entry's lines are logs", () => {
		const planned = level(1, false);
		const { current } = streakOf(entry("2026-12-22", [log], planned));
		expect(current).toEqual({ from: "2026-12-22", to: "2026-12-23", days: 2 });
		const partly = streakOf(entry("2026-12-21", [log, plan], planned));
		expect(partly).toMatchObject({ current: null, longest: { days: 1 } });
	});

	it("S-3: today doesn't end it before the day is over, but an empty yesterday does", () => {
		expect(streakOf(entry("2026-12-22", [log])).current?.days).toBe(1);
		expect(streakOf(entry("2026-12-21", [log])).current).toBeNull();
	});

	it("S-3: a recovery day counts even when its cell holds a level of its own", () => {
		const { current } = streakOf(
			entry("2026-12-20", [], level(3)),
			entry("2026-12-21", [plan], level(0, false))
		);
		expect(current?.days).toBe(4);
	});

	it("S-3: recovery days after today don't count yet", () => {
		const { current, longest } = streakOf(entry("2026-12-22", [], level(5)));
		expect(current).toEqual({ from: "2026-12-22", to: "2026-12-23", days: 2 });
		expect(longest).toEqual(current);
	});

	it("S-3: before the first training day there is no streak at all", () => {
		expect(streakOf()).toMatchObject({ current: null, longest: null });
	});

	it("#30: logs after today don't count yet", () => {
		const { current, longest } = streakOf(entry(TODAY, [log]), entry("2026-12-24", [log]));
		expect(current?.days).toBe(1);
		expect(longest?.days).toBe(1);
	});

	it("#30: of two equally long streaks, the first one is the longest", () => {
		const { longest } = streakOf(entry("2026-12-10", [log]), entry("2026-12-12", [log]));
		expect(longest?.from).toBe("2026-12-10");
	});

	it("#30: a day that was trained and is a recovery day too shows as trained", () => {
		const { calendar } = streakOf(entry("2026-12-21", [], level(2)), entry("2026-12-22", [log]));
		expect(calendar.find(({ date }) => date === "2026-12-22")?.state).toBe("trained");
	});

	it("S-3: goes on over a change of month, of year and of the clocks", () => {
		const days = ["2026-03-28", "2026-03-29", "2026-03-30", "2026-03-31", "2026-04-01"];
		expect(
			getStreak(
				days.map((d) => entry(d, [log])),
				"2026-04-01"
			).current?.days
		).toBe(5);
		expect(getStreak([entry("2026-12-30", [], level(4))], "2027-01-02").current?.days).toBe(4);
	});

	it("S-3: the calendar has five weeks from Monday to Sunday, ending with this week", () => {
		const { calendar } = streakOf(entry("2026-12-21", [log], level(1)));
		expect(calendar).toHaveLength(35);
		expect(calendar[0]).toEqual({ date: "2026-11-23", state: "none" });
		expect(calendar.slice(27)).toEqual([
			{ date: "2026-12-20", state: "none" },
			{ date: "2026-12-21", state: "trained" },
			{ date: "2026-12-22", state: "recovering" },
			{ date: "2026-12-23", state: "none" },
			{ date: "2026-12-24", state: "future" },
			{ date: "2026-12-25", state: "future" },
			{ date: "2026-12-26", state: "future" },
			{ date: "2026-12-27", state: "future" },
		]);
	});

	it.each([
		["2026-12-21", "2026-12-27"],
		["2026-12-27", "2026-12-27"],
		["2026-12-28", "2027-01-03"],
	])("S-3: on %s the calendar ends on Sunday %s", (today, sunday) => {
		expect(getStreak([], today).calendar.at(-1)?.date).toBe(sunday);
	});
});

describe("getPlansCompleted", () => {
	it("S-4: counts the done lines out of all lines of a day, over all targets", () => {
		const { days, total } = getPlansCompleted(
			[
				entry(TODAY, [log, log, log, plan], level(2, false)),
				entry(TODAY, [log, plan], null, "back"),
				entry("2026-12-22", [plan]),
			],
			TODAY
		);
		expect(days.at(-1)).toEqual({ date: TODAY, done: 4, all: 6 });
		expect(total).toEqual({ done: 4, all: 7 });
	});

	it("#30: a line counts also when all its values belong to removed metrics", () => {
		const { total } = getPlansCompleted(
			[entry(TODAY, [{ done: true, values: { gone: 5 } }, plan])],
			TODAY
		);
		expect(total).toEqual({ done: 1, all: 2 });
	});

	it("S-4: covers the last 14 days, today included, and no future day", () => {
		const { days, total } = getPlansCompleted(
			[
				entry("2026-12-09", [log]),
				entry("2026-12-10", [log]),
				entry("2026-12-24", [plan]),
				entry(TODAY, [], level(1)),
			],
			TODAY
		);
		expect(days).toHaveLength(14);
		expect(days[0]).toEqual({ date: "2026-12-10", done: 1, all: 1 });
		expect(days.at(-1)).toEqual({ date: TODAY, done: 0, all: 0 });
		expect(total).toEqual({ done: 1, all: 1 });
	});
});

describe("getVolume", () => {
	const today = (...details) => getVolume([entry(TODAY, details)], chest, "day", TODAY).at(-1);

	it("S-5: multiplies a log's number values and adds up the day's logs, plans left out", () => {
		expect(today(line(3, 10, 20), line(1, 8, 25), line(5, 5, 100, false))?.volume).toBe(800);
	});

	it("S-5: a large number counts as a number", () => {
		const target = { ...chest, metrics: [metric("sets"), metric("reps", "large-number")] };
		expect(numberMetrics(target).map(({ id }) => id)).toEqual(["sets", "reps"]);
	});

	it("S-5: leaves empty and zero values out of the product", () => {
		expect(today(line(3, 10, 0))?.volume).toBe(30);
		expect(today(line(3, undefined, 20))?.volume).toBe(60);
	});

	it("S-5: a log with no value left has a volume of 0, and a checkbox doesn't count", () => {
		expect(today(line(0, 0))?.volume).toBe(0);
		expect(today({ done: true, values: { warm: true } })?.volume).toBe(0);
	});

	it("S-10: values of a removed metric don't count", () => {
		expect(today({ done: true, values: { sets: 2, gone: 50 } })?.volume).toBe(2);
	});

	it("S-5: Daily is the last 14 days, days without logs included, for this target only", () => {
		const volumes = getVolume(
			[
				entry("2026-12-09", [log]),
				entry("2026-12-10", [log]),
				entry(TODAY, [log], null, "back"),
				entry("2026-12-24", [log]),
			],
			chest,
			"day",
			TODAY
		);
		expect(volumes).toHaveLength(14);
		expect(volumes[0]).toEqual({ from: "2026-12-10", to: "2026-12-10", volume: 200 });
		expect(volumes.slice(1).every(({ volume }) => volume === 0)).toBe(true);
	});

	it("S-5: Weekly is the last 8 weeks, Monday to Sunday, with this week so far", () => {
		const volumes = getVolume(
			[
				entry("2026-11-01", [log]),
				entry("2026-11-02", [log]),
				entry("2026-12-20", [log]),
				entry("2026-12-21", [log]),
				entry(TODAY, [log]),
				entry("2026-12-24", [log]),
			],
			chest,
			"week",
			TODAY
		);
		expect(volumes).toHaveLength(8);
		expect(volumes[0]).toEqual({ from: "2026-11-02", to: "2026-11-08", volume: 200 });
		expect(volumes[6]).toEqual({ from: "2026-12-14", to: "2026-12-20", volume: 200 });
		expect(volumes[7]).toEqual({ from: "2026-12-21", to: TODAY, volume: 400 });
	});
});

describe("getHighest", () => {
	const kg = chest.metrics[2];

	it("S-6: gives a day's highest value of the metric in its logs, plans left out", () => {
		const details = [line(1, 10, 20), line(1, 8, 25), line(1, 1, 90, false)];
		expect(getHighest([entry(TODAY, details)], chest, kg, TODAY)).toEqual([
			{ date: TODAY, value: 25 },
		]);
	});

	it("S-6: a day without a value, or with only a 0, has no point", () => {
		const entries = [
			entry("2026-12-21", [line(1, 10, 0)]),
			entry("2026-12-22", [line(1, 10)]),
			entry(TODAY, [plan]),
		];
		expect(getHighest(entries, chest, kg, TODAY)).toEqual([]);
	});

	it("#30, S-6: covers the last 56 days, by date", () => {
		const entries = ["2026-10-28", "2026-10-29", "2026-12-24"].map((d) => entry(d, [log]));
		expect(getHighest(entries, chest, kg, TODAY)).toEqual([{ date: "2026-10-29", value: 20 }]);
	});
});

describe("numberMetrics", () => {
	it("S-5: leaves out the checkboxes", () => {
		expect(numberMetrics(chest).map(({ id }) => id)).toEqual(["sets", "reps", "kg"]);
	});
});

describe("entriesOfProtocol", () => {
	const archived = [
		{ target: { id: "old" }, protocolId: "p1", protocolName: "Mine" },
		{ target: { id: "other" }, protocolId: "p2", protocolName: "Other" },
	];
	const entries = ["chest", "hidden", "old", "other"].map((id) => entry(TODAY, [log], null, id));

	it("S-7: covers the current protocol's targets, hidden and archived ones included", () => {
		const protocol = { id: "p1", targets: [chest, { id: "hidden", hidden: true }] };
		expect(
			entriesOfProtocol({ protocol, archived, entries }).map(({ targetId }) => targetId)
		).toEqual(["chest", "hidden", "old"]);
	});

	it("S-7: covers nothing when no protocol is saved", () => {
		expect(entriesOfProtocol({ protocol: null, archived, entries })).toEqual([]);
	});
});

describe("where the clocks change", () => {
	const zone = process.env.TZ;
	beforeEach(() => {
		process.env.TZ = "Europe/Warsaw"; // back by an hour on 2026-10-25, a day of 25 hours
	});
	afterEach(() => {
		if (zone === undefined) delete process.env.TZ;
		else process.env.TZ = zone;
	});

	it("S-5, #423: a day of 23 hours counts as one: a streak that ended before yesterday isn't current", () => {
		// Forward by an hour on 2027-03-28
		expect(new Date(2027, 2, 29).getTime() - new Date(2027, 2, 28).getTime()).toBe(23 * 3_600_000);
		expect(daysBetween("2027-03-27", "2027-03-29")).toBe(2);
		expect(getStreak([entry("2027-03-27", [log])], "2027-03-29").current).toBeNull();
	});

	it("S-3, S-5, S-6: no day is lost or counted twice", () => {
		expect(new Date(2026, 9, 26).getTime() - new Date(2026, 9, 25).getTime()).toBe(25 * 3_600_000);
		const entries = ["2026-10-24", "2026-10-25", "2026-10-26"].map((d) => entry(d, [log]));
		const today = "2026-10-27";
		expect(getStreak(entries, today).current).toEqual({
			from: "2026-10-24",
			to: "2026-10-26",
			days: 3,
		});
		expect(
			getVolume(entries, chest, "week", today)
				.slice(-2)
				.map(({ volume }) => volume)
		).toEqual([400, 200]);
		expect(new Set(getVolume(entries, chest, "day", today).map(({ from }) => from)).size).toBe(14);
		expect(getHighest(entries, chest, chest.metrics[2], today)).toHaveLength(3);
	});
});
