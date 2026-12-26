// Pure helpers the tracker needs, on the entry model (ADR 0032): the recovery tail reads the entry's level snapshot
// (M-21), never the protocol's levels.
import { DATA_LIMITS } from "@app/shared";
import type { EntryData, EntryLevel, Line } from "@app/shared";

import { fromLocalDate, toLocalDate } from "@/utils/date";

import type { Target } from "./protocol-targets.ts";

/** Whether the entry holds nothing: no lines, no level and no notes; notes of only whitespace count as none. It is
 * never stored (M-22). */
export const isEmptyEntry = (data: EntryData): boolean =>
	data.details.length === 0 && data.level === null && !data.notes?.trim();

/** Level 0 (M-32): the work was done, and nobody rated the effort. */
export const UNRATED = { intensity: 0, recovery: 0 } as const;
export const isUnrated = (level: EntryLevel): boolean =>
	level.done &&
	!level.levelId &&
	level.intensity === UNRATED.intensity &&
	level.recovery === UNRATED.recovery;

/** Whether there are lines and all of them are logs. */
export const hasOnlyLogs = (lines: readonly Pick<Line, "done">[]): boolean =>
	lines.length > 0 && lines.every((line) => line.done);

/**
 * The level as the app shows and counts it (M-32). An entry with only logs has a done one: the level that was set, or level 0.
 * It is never stored: the entry keeps the level as it was set, for when a line is unticked or a plan added.
 */
export function effectiveLevel({
	details,
	level,
}: {
	details: readonly Pick<Line, "done">[];
	level: EntryLevel | null;
}): EntryLevel | null {
	if (level?.done || !hasOnlyLogs(details)) return level;
	return { ...(level ?? UNRATED), done: true };
}

/** The parts of an entry that the Entry modal stores apart from each other (M-30). An entry without notes has "". */
export interface EntryParts {
	details: Line[];
	level: EntryLevel | null;
	notes: string;
}
export type EntryPart = keyof EntryParts;
export const ENTRY_PARTS: readonly EntryPart[] = ["level", "details", "notes"];

/** The parts of a cell's entry; a cell without one has empty parts. */
export const partsOf = (entry: EntryData | undefined): EntryParts => ({
	details: entry?.details ?? [],
	level: entry?.level ?? null,
	notes: entry?.notes ?? "",
});

const isSameLine = (a: Line, b: Line): boolean => {
	const ids = Object.keys(a.values);
	return (
		a.done === b.done &&
		ids.length === Object.keys(b.values).length &&
		ids.every((id) => a.values[id] === b.values[id])
	);
};

const isSame: { [P in EntryPart]: (a: EntryParts[P], b: EntryParts[P]) => boolean } = {
	details: (a, b) =>
		a.length === b.length && a.every((line, i) => !!b[i] && isSameLine(line, b[i])),
	level: (a, b) =>
		a === b ||
		(!!a &&
			!!b &&
			a.levelId === b.levelId &&
			a.intensity === b.intensity &&
			a.recovery === b.recovery &&
			a.done === b.done),
	notes: (a, b) => a === b,
};

/** Whether both hold the same in this part. The order of a line's values doesn't count. */
export const isSamePart = <P extends EntryPart>(
	part: P,
	a: Pick<EntryParts, P>,
	b: Pick<EntryParts, P>
): boolean => isSame[part](a[part], b[part]);

/** How many days back the recovery display looks: the longest recovery of the target's levels or of its entries' levels. */
export const recoveryTailDays = (target: Pick<Target, "levels">, entries: EntryData[]): number =>
	Math.max(
		0,
		...target.levels.map((l) => l.recovery),
		...entries.map((e) => e.level?.recovery ?? 0)
	);

export interface RecoveryLevel {
	/** Days of recovery left today. */
	today: number;
	/** The recovery the level that casts it asked for. */
	initial: number;
	/** The casting level is done (true) or planned (false) (M-11). */
	done: boolean;
	/** The day before has a level of its own, so the tail starts, or goes on, at its pill. */
	afterLevel: boolean;
}

/**
 * The tail one target's entries cast on `date` (T-7, T-9). An entry `i` days back (1..lookbackDays) with a level of
 * recovery r leaves r - i + 1 days. A done tail beats a planned one; within the same state the most days left wins, and
 * the most recent entry wins a tie. An entry with no level casts nothing. Null when the entry on `date` has a level of
 * its own, or when no day leaves any recovery.
 */
export function getRecoveryLevel(
	date: string,
	entries: EntryData[],
	lookbackDays: number
): RecoveryLevel | null {
	const levelByDate = new Map(entries.map((e) => [e.date, effectiveLevel(e)]));
	if (levelByDate.get(date)) return null;
	let best: Omit<RecoveryLevel, "afterLevel"> | null = null;
	let afterLevel = false;
	for (let daysBack = 1; daysBack <= lookbackDays; daysBack++) {
		const day = fromLocalDate(date);
		day.setDate(day.getDate() - daysBack);
		const level = levelByDate.get(toLocalDate(day));
		if (!level) continue;
		if (daysBack === 1) afterLevel = true;
		const today = level.recovery - daysBack + 1;
		if (today <= 0) continue;
		const wins =
			!best || (level.done && !best.done) || (level.done === best.done && today > best.today);
		if (wins) best = { today, initial: level.recovery, done: level.done };
	}
	return best && { ...best, afterLevel };
}

/** A value the line doesn't have shows as this (T-8). */
export const MISSING_VALUE = "?";

/** Between the values of a line's text. */
export const SEPARATOR = "·";

/**
 * One line's text in the cell (T-8): the values of the target's current metrics in the metric order, joined with "·",
 * checkboxes as Y or N ("3·10·Y"), and a value the line doesn't have as "?" ("3·?·20"). A value of a removed metric
 * isn't shown (M-21), so a target with no metrics shows no text.
 */
export const formatLine = (line: Line, target: Pick<Target, "metrics">): string =>
	target.metrics.map((m) => valueText(line.values[m.id])).join(SEPARATOR);

function valueText(value: Line["values"][string] | undefined): string {
	if (value === undefined) return MISSING_VALUE;
	if (typeof value === "boolean") return value ? "Y" : "N";
	return String(value);
}

/** Values that a copy left out, because the destination has no such metric: the source's metric, and how many (D-6). */
export interface SkippedValues {
	label: string;
	count: number;
}

/** What Duplicate and Move bring to the destination, and the values it skipped (D-2, D-6). */
export interface EntryCopy extends Pick<EntryData, "details" | "level" | "notes"> {
	skipped: SkippedValues[];
}

type Metric = Target["metrics"][number];

/** Whether a metric's values are numbers. The two number types differ only in their limit and steps (P-27). */
export const isNumeric = (metric: { type: Metric["type"] }) => metric.type !== "checkbox";

/** The most that a number box of this type takes (M-4). */
export const maxValue = (type: Metric["type"]) =>
	type === "large-number" ? DATA_LIMITS.largeValue : DATA_LIMITS.value;

/**
 * The metric of `to` that takes each metric's values, by the id of the metric in `from`: the one with the same label and
 * type (D-2), where both number types count as one. Labels are compared without case, but nothing stops a target from
 * having two that differ only in case (or not at all), so each metric takes one other's values at most, and the same
 * spelling goes first.
 */
function matchMetrics(from: Metric[], to: Metric[]): Map<string, string> {
	const matches = new Map<string, string>();
	const taken = new Set<string>();
	for (const spelling of [(label: string) => label, (label: string) => label.toLowerCase()])
		for (const { id, label, type } of from) {
			if (matches.has(id)) continue;
			const match = to.find(
				(m) =>
					isNumeric(m) === isNumeric({ type }) &&
					spelling(m.label) === spelling(label) &&
					!taken.has(m.id)
			);
			if (!match) continue;
			matches.set(id, match.id);
			taken.add(match.id);
		}
	return matches;
}

/**
 * The copy of a saved entry for a cell of `target` (D-2). In the source's own row it is the entry as it is. In another
 * row, each value goes to the metric with the same label and type, or is skipped; the lines, the level and the notes
 * stay. A target without metrics shows no lines (M-4), so it gets none, and the level as the lines made it (D-4).
 */
export function copyEntry(
	source: { target: Target; entry: EntryData },
	target: Pick<Target, "id" | "metrics">
): EntryCopy {
	const { entry } = source;
	const { metrics } = source.target;
	if (source.target.id === target.id) return { ...entry, skipped: [] };
	const matches = matchMetrics(metrics, target.metrics);

	const details = entry.details.map((line) => {
		const values: Line["values"] = {};
		for (const { id } of metrics) {
			const match = matches.get(id);
			const value = line.values[id];
			if (match !== undefined && value !== undefined) values[match] = value;
		}
		return { ...line, values };
	});
	const skipped = metrics
		.filter(({ id }) => !matches.has(id))
		.map(({ id, label }) => ({
			label,
			count: entry.details.filter((line) => line.values[id] !== undefined).length,
		}))
		.filter(({ count }) => count > 0);
	return target.metrics.length
		? { ...entry, details, skipped }
		: { ...entry, details: [], level: effectiveLevel(entry), skipped };
}
