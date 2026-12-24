// The Entry modal's rules that don't need React (spec: tracker.md, M-4 to M-24; ADR 0032, "The entry"): the day rules,
// the lines' inputs and what Save writes from them, the notes' text, and the toast's text.
import type { EntryCopy, SkippedValues } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import { DATA_LIMITS } from "@app/shared";
import type { EntryData, EntryLevel, Line } from "@app/shared";

import { fromLocalDate, toLocalDate } from "@/utils/date";
import { cleanInput, truncate } from "@/utils/text";

/** An entry holds at most this many lines (M-4). */
export const MAX_LINES = DATA_LIMITS.lines;
/** Notes hold up to this many characters (M-3). */
export const MAX_NOTES = DATA_LIMITS.notes;
/** A number value is whole, from 0 to this (M-4, P-27). */
export const MAX_VALUE = DATA_LIMITS.value;
/** A custom level's intensity and recovery are whole, from 0 to these (M-15). */
export const MAX_INTENSITY = DATA_LIMITS.intensity;
export const MAX_RECOVERY = DATA_LIMITS.recovery;

/** The day of a local date, seen from `today`: the day rules depend on it (M-6, M-8, M-12, M-13, D-4). */
export type Day = "past" | "today" | "future";
// ISO dates sort by time
export const dayFrom = (date: string, today: string): Day =>
	date < today ? "past" : date > today ? "future" : "today";

/** The same by the device's calendar now. */
export const dayOf = (date: string): Day => dayFrom(date, toLocalDate(new Date()));

/** A level set now is done on a past day, planned on a future one, and as the switch says today (M-12, M-15). */
export const doneOn = (day: Day, logging: boolean): boolean =>
	day === "past" || (day === "today" && logging);

/** How a level button or a cell shows a level (M-11, T-6). */
export const levelState = (level: EntryLevel | null | undefined) =>
	level ? (level.done ? "done" : "planned") : null;

/**
 * What the modal opens on: the cell's entry, or the copy a Duplicate brings (D-2), as the day takes it (D-4).
 */
export function openingEntry(
	entry: EntryData | undefined,
	draft: EntryCopy | undefined,
	day: Day
): Pick<EntryData, "details" | "level" | "notes"> {
	const source = draft ?? entry;
	if (!source) return { details: [], level: null };
	return draft ? copyForDay(source, day) : source;
}

/** A copy as `day` takes it: on a future one, its logs become plans and a done level a planned one (D-4). */
export function copyForDay<T extends Pick<EntryData, "details" | "level">>(copy: T, day: Day): T {
	if (day !== "future") return copy;
	return {
		...copy,
		details: copy.details.map((line) => ({ ...line, done: false })),
		level: copy.level && { ...copy.level, done: false },
	};
}

// ------------------------------------------------------------------------------------------------------------------
// Lines

type Metric = Target["metrics"][number];
/** An input's state: a number, a checkbox's tick, or undefined for an empty number box. */
export type Value = number | boolean | undefined;
export type Inputs = Record<string, Value>;

/** One line in the modal: its stored values, its inputs as they opened and as they are now, and its Done box. */
export interface Row {
	key: number;
	stored: Line["values"];
	opening: Inputs;
	inputs: Inputs;
	done: boolean;
}

// A stored value counts only if its type is the metric's: one of another type can't be shown, so it isn't kept
const storedValue = (metric: Metric, values: Line["values"]): Value => {
	const value = values[metric.id];
	return typeof value === (metric.type === "checkbox" ? "boolean" : "number") ? value : undefined;
};

// Rows are keyed in React state only: lines have no ids (ADR 0032)
let nextKey = 0;

/**
 * A stored line as the modal opens it: one input per current metric, with the line's value, or empty (a number) or
 * unticked (a checkbox) when the line has none (M-21). Values of removed metrics stay in `stored`, not shown.
 */
export function rowOf(target: Pick<Target, "metrics">, line: Line): Row {
	const opening: Inputs = Object.fromEntries(
		target.metrics.map((m) => [
			m.id,
			storedValue(m, line.values) ?? (m.type === "checkbox" ? false : undefined),
		])
	);
	return { key: nextKey++, stored: line.values, opening, inputs: opening, done: line.done };
}

/** A new line: the metrics' default values, ticked for a log and unticked for a plan (M-6). */
export const newRow = (target: Pick<Target, "metrics">, done: boolean): Row =>
	rowOf(target, { values: Object.fromEntries(target.metrics.map((m) => [m.id, m.default])), done });

/**
 * The line Save writes (M-21): only the current metrics' values. An input the user changed (its final state differs
 * from how it opened) writes its state, and an emptied number box nothing; an unchanged one keeps the stored value, if
 * any. So ticking and unticking a checkbox stores nothing, and the values of removed metrics go.
 */
export function lineOf(target: Pick<Target, "metrics">, row: Row): Line {
	const values: Line["values"] = {};
	for (const metric of target.metrics) {
		const input = row.inputs[metric.id];
		const value = input !== row.opening[metric.id] ? input : storedValue(metric, row.stored);
		if (value !== undefined) values[metric.id] = value;
	}
	return { values, done: row.done };
}

/** A number box's text as a value: whole, from 0 to `max`; undefined when the box is empty (M-4, M-15). */
export function toNumber(text: string, max: number): number | undefined {
	if (text.trim() === "") return undefined;
	const value = Math.round(Number(text));
	return Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : undefined;
}

// ------------------------------------------------------------------------------------------------------------------
// Notes

/**
 * The notes as typed or pasted, cut to 1000 characters (M-3). They keep line feeds and tabs and drop every other
 * control character and any lone surrogate, which the record's string rule refuses (ADR 0032), so Save can't fail on
 * them.
 */
export const cleanNotes = (text: string): string =>
	truncate(cleanInput(text, { multiline: true }), MAX_NOTES);

// ------------------------------------------------------------------------------------------------------------------
// The toast

const listOf = (parts: string[]) =>
	parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

/** The Delete toast's text: which cell, and what its entry held (its lines, level and notes) (M-17). */
export function deletedSummary(target: Pick<Target, "name">, entry: EntryData): string {
	const parts: string[] = [];
	const lines = entry.details.length;
	if (lines) parts.push(`${lines} ${lines === 1 ? "line" : "lines"}`);
	if (entry.level) parts.push(`a ${levelState(entry.level)} level`);
	if (entry.notes) parts.push("notes");
	const day = fromLocalDate(entry.date).toDateString();
	return `Deleted ${target.name}, ${day}: ${listOf(parts)}.`;
}

/** The toast's text after a copy that skipped values: which cell, and how many values of which metrics (D-6). */
export function skippedSummary(
	target: Pick<Target, "name">,
	date: string,
	skipped: SkippedValues[]
): string {
	const day = fromLocalDate(date).toDateString();
	return `Copy to ${target.name}, ${day}: skipped ${skippedValues(target, skipped)}.`;
}

/** How many values of which metrics a copy left out, and why (D-6). */
export function skippedValues(target: Pick<Target, "name">, skipped: SkippedValues[]): string {
	const parts = skipped.map(
		({ label, count }) => `${label} (${count} ${count === 1 ? "value" : "values"})`
	);
	return `${listOf(parts)}, because ${target.name} has no matching metric`;
}
