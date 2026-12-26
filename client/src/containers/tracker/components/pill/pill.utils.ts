import { ENTRY_PARTS, effectiveLevel, formatLine, isSamePart, partsOf } from "@/data/entry-utils";
import type { RecoveryLevel } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";
import type { CSSProperties } from "react";

import { levelState } from "@/containers/entry-modal/entry-modal.utils";
import { fromLocalDate } from "@/utils/date";

import type { PillProps } from "./pill.tsx";

/** A cell's name says at most this many lines, and how many more there are (T-10), whatever the pill has room for. */
const MAX_NAMED_LINES = 3;

/** The longest line that the stylesheet has a text size for, 99999·100·100 (T-8). */
const MAX_LENGTH = 13;

/** The first `max` lines as text, each a log or a plan, and how many more there are; a target with no metrics shows none (T-8). */
export function shownLines(target: Target, entry: EntryData | undefined, max: number) {
	const lines = (entry?.details ?? [])
		.map((line) => ({ text: formatLine(line, target), kind: line.done ? "log" : "plan" }))
		.filter((line) => line.text)
		.map((line) => ({ ...line, length: Math.min(line.text.length, MAX_LENGTH) }));
	const shown = lines.slice(0, max);
	return { shown, more: lines.length - shown.length };
}

/** What a cell holds, in words. */
export function cellContent(target: Target, entry?: EntryData) {
	const { shown, more } = shownLines(target, entry, MAX_NAMED_LINES);
	const parts: string[] = [];
	const level = entry && effectiveLevel(entry);
	if (level) parts.push(`${levelState(level)} level, intensity ${level.intensity}`);
	for (const line of shown) parts.push(`${line.kind} ${line.text}`);
	if (more) parts.push(`${more} more line${more === 1 ? "" : "s"}`);
	// Lines that have no text, because the target has no metrics any more: the entry still isn't empty (M-21)
	const stored = entry?.details?.length ?? 0;
	if (stored && !shown.length) parts.push(`${stored} line${stored === 1 ? "" : "s"}`);
	if (entry?.notes) parts.push("note");
	if (!parts.length) parts.push("empty");
	return parts.join(", ");
}

/** The cell's name: its target and day, and what it shows (T-10), the recovery tail and today's mark included. */
export const cellName = (
	target: Target,
	date: string,
	entry?: EntryData,
	{ isToday, tail }: { isToday?: boolean; tail?: RecoveryLevel | null } = {}
) =>
	[
		target.name,
		fromLocalDate(date).toDateString(),
		...(isToday ? ["today"] : []),
		cellContent(target, entry),
		...(tail ? [tail.done ? "recovering" : "planned recovery"] : []),
	].join(", ");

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

const isSameEntry = (a: EntryData | undefined, b: EntryData | undefined) => {
	if (a === b) return true;
	if (!a || !b) return false;
	const [partsA, partsB] = [partsOf(a), partsOf(b)];
	return ENTRY_PARTS.every((part) => isSamePart(part, partsA, partsB));
};

const isSameTail = (a: RecoveryLevel | null, b: RecoveryLevel | null) =>
	a === b ||
	(!!a &&
		!!b &&
		a.today === b.today &&
		a.initial === b.initial &&
		a.done === b.done &&
		a.afterLevel === b.afterLevel);

const hasSameValues = <T extends object>(a: T, b: T) => {
	for (const key in b) if (a[key] !== b[key]) return false;
	return true;
};

/** Whether a pill with these props looks and works the same: the entry and the tail by their contents, the rest by identity. */
export const isSamePill = (a: PillProps, b: PillProps): boolean => {
	const { entry: entryA, recoveryLevel: tailA, ...restA } = a;
	const { entry: entryB, recoveryLevel: tailB, ...restB } = b;
	return hasSameValues(restA, restB) && isSameTail(tailA, tailB) && isSameEntry(entryA, entryB);
};
