// What the quick actions do to an entry (Q-7 to Q-9). Each gets the entry as the write finds it (Q-11) and returns the new
// one, or null when there is nothing to write.
import type { EntryData, EntryLevel, Line } from "@app/shared";

import { MAX_LINES } from "@/containers/entry-modal/entry-modal.utils";

/** Something in the entry isn't done yet. */
export const hasPlans = (entry: EntryData | undefined) =>
	!!entry && (entry.details.some((line) => !line.done) || entry.level?.done === false);

export const markAllDone = (entry: EntryData): EntryData | null =>
	hasPlans(entry)
		? {
				...entry,
				details: entry.details.map((line) => ({ ...line, done: true })),
				level: entry.level && { ...entry.level, done: true },
			}
		: null;

export const withLevel = (entry: EntryData, level: EntryLevel | null): EntryData => ({
	...entry,
	level,
});

export const withLine = (entry: EntryData, line: Line): EntryData => {
	if (entry.details.length >= MAX_LINES)
		throw new Error(`This entry already has ${MAX_LINES} lines.`);
	return { ...entry, details: [...entry.details, line] };
};
