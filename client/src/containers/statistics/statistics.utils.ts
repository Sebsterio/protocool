// The statistics' calculations (docs/spec/statistics.md). Days are local dates (`YYYY-MM-DD`), which sort as text.
import { effectiveLevel } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { StatisticsData } from "@/data/statistics";
import type { EntryData, Line } from "@app/shared";

import { addDays, daysBetween, fromLocalDate } from "@/utils/date";

const CHART_DAYS = 14;
const CHART_WEEKS = 8;
const CALENDAR_WEEKS = 5;
/** The highest values' last 8 weeks (S-6). */
export const HIGHEST_DAYS = 7 * CHART_WEEKS;

/** `count` days in a row, the last one being `end`. */
const daysUpTo = (end: string, count: number) =>
	Array.from({ length: count }, (_, i) => addDays(end, i - count + 1));

/** The Monday of a day's week (S-3, S-5). */
const mondayOf = (date: string) => addDays(date, -((fromLocalDate(date).getDay() + 6) % 7));

/** The entries that the streak and the plans completed cover: the current protocol's, archived targets included (S-7). */
export function entriesOfProtocol({ protocol, archived, entries }: StatisticsData): EntryData[] {
	if (!protocol) return [];
	const ids = new Set([
		...protocol.targets.map(({ id }) => id),
		...archived.filter((a) => a.protocolId === protocol.id).map(({ target }) => target.id),
	]);
	return entries.filter(({ targetId }) => ids.has(targetId));
}

// ---- Streak (S-3) ----

/** Days in a row that count, both ends included. */
export interface Run {
	from: string;
	to: string;
	days: number;
}

/** "none" ends the streak; "future" is a day after today. */
export type DayState = "trained" | "recovering" | "none" | "future";

export interface Streak {
	/** The streak that today can still extend; null when the last one ended before yesterday. */
	current: Run | null;
	/** The first of the longest ones; null before the first training day. */
	longest: Run | null;
	/** Five weeks, Monday to Sunday, ending with this week. */
	calendar: { date: string; state: DayState }[];
}

export function getStreak(entries: EntryData[], today: string): Streak {
	const trained = new Set<string>();
	const recovering = new Set<string>();
	for (const entry of entries) {
		if (entry.date > today) continue;
		const level = effectiveLevel(entry);
		if (level?.done || entry.details.some((l) => l.done)) trained.add(entry.date);
		// A recovery day counts whatever its own cell holds, unlike in the tracker's tails (T-9)
		if (level?.done)
			for (let i = 1; i <= level.recovery; i++) {
				const date = addDays(entry.date, i);
				if (date > today) break;
				recovering.add(date);
			}
	}

	const runs: Run[] = [];
	for (const date of [...new Set([...trained, ...recovering])].sort()) {
		const last = runs.at(-1);
		if (last && addDays(last.to, 1) === date) {
			last.to = date;
			last.days++;
		} else runs.push({ from: date, to: date, days: 1 });
	}
	const last = runs.at(-1);

	const stateOf = (date: string): DayState => {
		if (date > today) return "future";
		if (trained.has(date)) return "trained";
		return recovering.has(date) ? "recovering" : "none";
	};
	return {
		// Today doesn't end it before the day is over
		current: last && daysBetween(last.to, today) <= 1 ? last : null,
		longest: runs.reduce<Run | null>((a, b) => (a && a.days >= b.days ? a : b), null),
		calendar: daysUpTo(addDays(mondayOf(today), 6), CALENDAR_WEEKS * 7).map((date) => ({
			date,
			state: stateOf(date),
		})),
	};
}

// ---- Plans completed (S-4) ----

/** Done lines and all lines. The share is done / all; without lines there is none. */
export interface Completion {
	done: number;
	all: number;
}

export interface PlansCompleted {
	days: (Completion & { date: string })[];
	total: Completion;
}

const countLines = (entries: EntryData[]): Completion => {
	const lines = entries.flatMap(({ details }) => details);
	return { done: lines.filter((l) => l.done).length, all: lines.length };
};

/** The last 14 days, today included. */
export function getPlansCompleted(entries: EntryData[], today: string): PlansCompleted {
	const days = daysUpTo(today, CHART_DAYS).map((date) => ({
		date,
		...countLines(entries.filter((entry) => entry.date === date)),
	}));
	return {
		days,
		total: days.reduce(
			(total, { done, all }) => ({ done: total.done + done, all: total.all + all }),
			{ done: 0, all: 0 }
		),
	};
}

// ---- By target (S-5, S-6, S-10) ----

export type NumberMetric = Exclude<Target["metrics"][number], { type: "checkbox" }>;

/** The metrics that have values to chart: checkboxes don't count (S-5). */
export const numberMetrics = (target: Target): NumberMetric[] =>
	target.metrics.filter((metric) => metric.type !== "checkbox");

/** Undefined for an empty value and for a 0, which both charts leave out. */
const valueOf = (line: Line, metric: NumberMetric): number | undefined => {
	const value = line.values[metric.id];
	return typeof value === "number" && value > 0 ? value : undefined;
};

const volumeOf = (line: Line, metrics: NumberMetric[]): number => {
	const values = metrics.flatMap((metric) => valueOf(line, metric) ?? []);
	return values.length ? values.reduce((a, b) => a * b) : 0;
};

/** The logs of one target by day. */
const logsByDate = (entries: EntryData[], target: Target) =>
	new Map(
		entries
			.filter(({ targetId }) => targetId === target.id)
			.map(({ date, details }) => [date, details.filter((l) => l.done)])
	);

/** The volume of the days from `from` to `to`. */
export interface Volume {
	from: string;
	to: string;
	volume: number;
}

/** One target's volume in each of the last 14 days, or in each of the last 8 weeks with this week so far. */
export function getVolume(
	entries: EntryData[],
	target: Target,
	per: "day" | "week",
	today: string
): Volume[] {
	const metrics = numberMetrics(target);
	const logs = logsByDate(entries, target);
	const sumOf = (dates: string[]) =>
		dates
			.flatMap((date) => logs.get(date) ?? [])
			.reduce((sum, line) => sum + volumeOf(line, metrics), 0);

	if (per === "day")
		return daysUpTo(today, CHART_DAYS).map((date) => ({
			from: date,
			to: date,
			volume: sumOf([date]),
		}));
	const thisMonday = mondayOf(today);
	return Array.from({ length: CHART_WEEKS }, (_, i) => {
		const from = addDays(thisMonday, (i - CHART_WEEKS + 1) * 7);
		const sunday = addDays(from, 6);
		const to = sunday < today ? sunday : today;
		return { from, to, volume: sumOf(daysUpTo(to, daysBetween(from, to) + 1)) };
	});
}

export interface Highest {
	date: string;
	value: number;
}

/** One metric's highest value in each day's logs over the last 8 weeks; days without a value are left out. */
export function getHighest(
	entries: EntryData[],
	target: Target,
	metric: NumberMetric,
	today: string
): Highest[] {
	const logs = logsByDate(entries, target);
	return daysUpTo(today, HIGHEST_DAYS).flatMap((date) => {
		const values = (logs.get(date) ?? []).flatMap((line) => valueOf(line, metric) ?? []);
		return values.length ? [{ date, value: Math.max(...values) }] : [];
	});
}
