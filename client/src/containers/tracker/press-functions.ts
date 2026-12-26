// What the press functions that change an entry do to it (T-20, T-21). Each gets the entry as the write finds it (Q-11) and
// returns the new one, or null when there is nothing to do.
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";

import { UNRATED } from "@/containers/entry-modal/entry-modal.utils";
import type { Day } from "@/containers/entry-modal/entry-modal.utils";

/** Done has something to set: a line, a planned level, or the level that lines without one get (Q-7). */
export const canMarkDone = (entry: EntryData | undefined) =>
	!!entry &&
	(entry.details.some((line) => !line.done) ||
		(entry.level ? !entry.level.done : entry.details.length > 0));

/** Lines without a level get one with intensity 0, for the done colour. */
export const markAllDone = (entry: EntryData): EntryData | null =>
	canMarkDone(entry)
		? {
				...entry,
				details: entry.details.map((line) => ({ ...line, done: true })),
				level: { ...(entry.level ?? UNRATED), done: true },
			}
		: null;

/** Ticks the first line that isn't done. The level stays (T-20). */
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
 * follows, after the last one none, and from none or a level that isn't the target's the first.
 */
export function cycleLevel(
	entry: EntryData,
	{ levels }: Pick<Target, "levels">,
	day: Day
): EntryData | null {
	const { level } = entry;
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
