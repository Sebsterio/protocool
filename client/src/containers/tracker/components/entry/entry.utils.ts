import { formatLine } from "@/data/entry-utils";
import type { RecoveryLevel } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@workout-optimizer/shared";
import type { CSSProperties } from "react";

import { levelState } from "@/containers/entry-modal/entry-modal.utils";
import { fromLocalDate } from "@/utils/date";

/** A cell shows at most this many lines of text, then "…" (T-8). */
const MAX_SHOWN_LINES = 3;

/** One text line per line, a log or a plan; a target with no metrics shows none (T-8). */
export function shownLines(target: Target, entry?: EntryData) {
	const lines = (entry?.details ?? [])
		.map((line) => ({ text: formatLine(line, target), kind: line.done ? "log" : "plan" }))
		.filter((line) => line.text);
	const shown = lines.slice(0, MAX_SHOWN_LINES);
	return { shown, more: lines.length - shown.length };
}

export function cellName(
	target: Target,
	date: string,
	entry?: EntryData,
	{ shown, more } = shownLines(target, entry)
) {
	const parts: string[] = [];
	if (entry?.level)
		parts.push(`${levelState(entry.level)} level, intensity ${entry.level.intensity}`);
	for (const line of shown) parts.push(`${line.kind} ${line.text}`);
	if (more) parts.push(`${more} more line${more === 1 ? "" : "s"}`);
	// Lines the cell can't show, because the target has no metrics any more: the entry still isn't empty (M-21)
	const stored = entry?.details?.length ?? 0;
	if (stored && !shown.length) parts.push(`${stored} line${stored === 1 ? "" : "s"}`);
	if (entry?.notes) parts.push("note");
	if (!parts.length) parts.push("empty");
	return [target.name, fromLocalDate(date).toDateString(), ...parts].join(", ");
}

export const getIntensity = (intensity: number | undefined) =>
	intensity !== undefined && intensity < 3 ? intensity : "3";

export const getRecoveryLevelStyles = (
	recoveryLevel: RecoveryLevel
): CSSProperties & Record<`--${string}`, number> => ({
	"--background-width-multiplier": recoveryLevel.initial,
	"--background-pos-x-multiplier": recoveryLevel.initial - recoveryLevel.today,
});
