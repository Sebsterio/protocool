// The Entry modal's edits that aren't in the database yet when the page goes away (#437). On a reload or a close the browser
// ends the page before a database transaction is through, while localStorage is written at once. The next start stores them
// (`recover-edits.ts`).
import type { CellId } from "./entries.ts";
import type { EntryParts } from "./entry-utils.ts";
import { randomHex } from "./meta.ts";

/** One item per modal, so that two tabs that close together both keep theirs. */
const PREFIX = "unsaved-entry:";

/** Edits that a page couldn't store before it went away. */
export interface UnsavedEdits extends CellId {
	/** The data that the edits were made on (`shownGeneration`). */
	generation: string;
	/** When the page went away, in Unix ms. */
	at: number;
	/** The stamp of the entry's version that the modal knew, if the cell had one. */
	seen?: string;
	/** Only the edited parts. */
	edits: Partial<EntryParts>;
	/** The versions that the edits may replace: what the modal knew, and what it was writing just then, if anything. */
	expected: EntryParts[];
}

/** A key for one modal's edits. */
export const newUnsavedKey = () => `${PREFIX}${randomHex()}`;

/** Keeps these edits for the next start. At once, so it works while the page goes away. */
export function keepUnsaved(key: string, unsaved: UnsavedEdits): void {
	try {
		localStorage.setItem(key, JSON.stringify(unsaved));
	} catch {
		// Blocked or full: only the database write is left, which may not get through
	}
}

/** The edits are stored, or their modal is in use again. */
export function forgetUnsaved(key: string): void {
	try {
		localStorage.removeItem(key);
	} catch {
		// Blocked, so nothing was kept
	}
}

export const unsavedKeys = () => {
	try {
		return Object.keys(localStorage).filter((key) => key.startsWith(PREFIX));
	} catch {
		return []; // blocked
	}
};

/** The data on the device is being deleted, so what was typed into it goes too. */
export const forgetAllUnsaved = () => unsavedKeys().forEach(forgetUnsaved);

/** Calls `recover` now if there are any, and whenever another tab leaves some behind. Returns the function that stops it. */
export function watchUnsaved(recover: () => void): () => void {
	// Only other tabs' changes give this event
	const onStorage = ({ key, newValue }: StorageEvent) => {
		if (key?.startsWith(PREFIX) && newValue !== null) recover();
	};
	if (unsavedKeys().length) recover();
	window.addEventListener("storage", onStorage);
	return () => window.removeEventListener("storage", onStorage);
}
