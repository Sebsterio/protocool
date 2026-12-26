// The Entry modal's edits that aren't in the database yet when the page goes away (#437). On a reload or a close the browser
// ends the page before a database transaction is through, while localStorage is written at once. The next start stores them.
import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { recoverEntryParts } from "./entries.ts";
import type { UnsavedEdits } from "./entries.ts";
import { ENTRY_PARTS } from "./entry-utils.ts";
import { randomHex } from "./meta.ts";
import { InvalidData } from "./write.ts";

/** One item per modal, so that two tabs that close together both keep theirs. */
const PREFIX = "unsaved-entry:";

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

/** Whether these have the shape of an entry's parts. The write checks their values. */
const areParts = (value: unknown, isPartial: boolean) => {
	if (!isObject(value)) return false;
	const { details, level, notes } = value;
	return (
		ENTRY_PARTS.every((part) => part in value || isPartial) &&
		(details === undefined || Array.isArray(details)) &&
		(level === undefined || level === null || isObject(level)) &&
		(notes === undefined || typeof notes === "string")
	);
};

const isUnsaved = (value: unknown): value is UnsavedEdits =>
	isObject(value) &&
	[value.date, value.targetId, value.generation].every((text) => typeof text === "string") &&
	Number.isInteger(value.at) &&
	areParts(value.edits, true) &&
	Array.isArray(value.expected) &&
	value.expected.every((parts) => areParts(parts, false));

function parse(text: string | null): UnsavedEdits | undefined {
	try {
		const value: unknown = JSON.parse(text ?? "null");
		return isUnsaved(value) ? value : undefined;
	} catch {
		return undefined;
	}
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

const unsavedKeys = () => {
	try {
		return Object.keys(localStorage).filter((key) => key.startsWith(PREFIX));
	} catch {
		return []; // blocked
	}
};

/** The data on the device is being deleted, so what was typed into it goes too. */
export const forgetAllUnsaved = () => unsavedKeys().forEach(forgetUnsaved);

/**
 * Stores what the last pages couldn't, in the order in which they went away. Edits of data or of a target that is gone, and
 * of a part that has changed since, are dropped: nobody is there to ask (A-22). When the database fails, they stay for
 * the next start.
 */
export async function recoverUnsaved(database: AppDatabase = db): Promise<void> {
	const all = unsavedKeys().map((key) => ({ key, unsaved: parse(localStorage.getItem(key)) }));
	all.sort((a, b) => (a.unsaved?.at ?? 0) - (b.unsaved?.at ?? 0));
	for (const { key, unsaved } of all) {
		if (unsaved)
			await recoverEntryParts(unsaved, database).catch((error: unknown) => {
				if (!(error instanceof InvalidData)) throw error;
			});
		forgetUnsaved(key);
	}
}

/**
 * Recovers now, and whenever another tab leaves edits behind while this one is open. Returns the function that stops it.
 * A failure is silent: the edits stay for the next start.
 */
export function startRecovery(): () => void {
	const recover = () => void recoverUnsaved().catch(() => undefined);
	// Only other tabs' changes give this event
	const onStorage = ({ key, newValue }: StorageEvent) => {
		if (key?.startsWith(PREFIX) && newValue !== null) recover();
	};
	recover();
	window.addEventListener("storage", onStorage);
	return () => window.removeEventListener("storage", onStorage);
}
