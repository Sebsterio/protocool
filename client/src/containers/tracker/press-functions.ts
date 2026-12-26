// What the press functions that change an entry do to it (T-20, T-21). Each gets the entry as the write finds it (Q-11) and
// returns the new one, or null when there is nothing to do.
import { UNRATED, effectiveLevel } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";

import type { Day } from "@/containers/entry-modal/entry-modal.utils";

/** Done has something to set: a line, a planned level, or level 0 in a cell without lines (Q-7). */
export const canMarkDone = (entry: EntryData | undefined) =>
	!entry || entry.details.some((line) => !line.done) || !effectiveLevel(entry)?.done;

/** With lines it only ticks them, which makes the level done (M-32), so that unticking one brings a planned level back. */
export const markAllDone = (entry: EntryData): EntryData | null =>
	!canMarkDone(entry)
		? null
		: entry.details.length
			? { ...entry, details: entry.details.map((line) => ({ ...line, done: true })) }
			: { ...entry, level: { ...(entry.level ?? UNRATED), done: true } };

/** Ticks the first line that isn't done (T-20). With the last one, the level is done (M-32). */
export const markNextDone = (entry: EntryData): EntryData | null => {
	const next = entry.details.findIndex((line) => !line.done);
	if (next < 0) return null;
	return {
		...entry,
		details: entry.details.map((line, i) => (i === next ? { ...line, done: true } : line)),
	};
};

/**
 * One step of the level (T-21): on today or a past day a planned level becomes done. Otherwise the target's next level
 * follows, after the last one none, and from none, level 0 or a level that isn't the target's the first.
 */
export function cycleLevel(
	entry: EntryData,
	{ levels }: Pick<Target, "levels">,
	day: Day
): EntryData | null {
	const level = effectiveLevel(entry);
	const done = day !== "future";
	if (done && level && !level.done) return { ...entry, level: { ...level, done } };
	if (!levels.length) return null;
	const current = levels.findIndex((l) => l.id === level?.levelId);
	const next = levels[current + 1];
	return {
		...entry,
		level: next
			? { levelId: next.id, intensity: next.intensity, recovery: next.recovery, done }
			: null,
	};
}
