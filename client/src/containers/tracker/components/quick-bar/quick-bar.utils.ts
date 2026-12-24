// What the quick actions do to an entry (Q-8, Q-9). Each gets the entry as the write finds it (Q-11) and returns the new
// one, or null when there is nothing to write.
import type { EntryData, EntryLevel, Line } from "@app/shared";

import { MAX_LINES } from "@/containers/entry-modal/entry-modal.utils";

export const withLevel = (entry: EntryData, level: EntryLevel | null): EntryData => ({
	...entry,
	level,
});

export const withLine = (entry: EntryData, line: Line): EntryData => {
	if (entry.details.length >= MAX_LINES)
		throw new Error(`This entry already has ${MAX_LINES} lines.`);
	return { ...entry, details: [...entry.details, line] };
};
