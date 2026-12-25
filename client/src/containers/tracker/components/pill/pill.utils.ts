import { formatLine } from "@/data/entry-utils";
import type { RecoveryLevel } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";
import type { CSSProperties } from "react";

import { levelState } from "@/containers/entry-modal/entry-modal.utils";
import { fromLocalDate } from "@/utils/date";

/** A cell's name says at most this many lines, and how many more there are (T-10), whatever the pill has room for. */
const MAX_NAMED_LINES = 3;

/** The first `max` lines as text, each a log or a plan, and how many more there are; a target with no metrics shows none (T-8). */
export function shownLines(target: Target, entry: EntryData | undefined, max: number) {
	const lines = (entry?.details ?? [])
		.map((line) => ({ text: formatLine(line, target), kind: line.done ? "log" : "plan" }))
		.filter((line) => line.text);
	const shown = lines.slice(0, max);
	return { shown, more: lines.length - shown.length };
}

/** What a cell holds, in words. */
export function cellContent(target: Target, entry?: EntryData) {
	const { shown, more } = shownLines(target, entry, MAX_NAMED_LINES);
	const parts: string[] = [];
	if (entry?.level)
		parts.push(`${levelState(entry.level)} level, intensity ${entry.level.intensity}`);
	for (const line of shown) parts.push(`${line.kind} ${line.text}`);
	if (more) parts.push(`${more} more line${more === 1 ? "" : "s"}`);
	// Lines that have no text, because the target has no metrics any more: the entry still isn't empty (M-21)
	const stored = entry?.details?.length ?? 0;
	if (stored && !shown.length) parts.push(`${stored} line${stored === 1 ? "" : "s"}`);
	if (entry?.notes) parts.push("note");
	if (!parts.length) parts.push("empty");
	return parts.join(", ");
}

export const cellName = (target: Target, date: string, entry?: EntryData) =>
	[target.name, fromLocalDate(date).toDateString(), cellContent(target, entry)].join(", ");

/** Whether every line of an entry is done, those there is no room for included. */
export const linesStateOf = (entry: EntryData) =>
	(entry.details ?? []).every((line) => line.done) ? "done" : "planned";

export const getIntensity = (intensity: number | undefined) =>
	intensity !== undefined && intensity < 3 ? intensity : "3";

export const getRecoveryLevelStyles = (
	recoveryLevel: RecoveryLevel
): CSSProperties & Record<`--${string}`, number> => ({
	"--background-width-multiplier": recoveryLevel.initial,
	"--background-pos-x-multiplier": recoveryLevel.initial - recoveryLevel.today,
});
