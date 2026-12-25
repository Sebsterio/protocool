// A new version of the app can't upgrade the database while another tab holds it open in the old version. That tab is
// asked to let go (Dexie does it), but a phone suspends the tabs in the background, so the question isn't answered and
// the new version never starts. So a hidden tab doesn't keep the database open.
import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";

/** How often a hidden tab lets go again (a sync or a late draft reopens the database), and a visible one retries. */
export const RELEASE_MS = 1000;

/** Lets the next use open it again. It also clears a failed open, after which Dexie refuses everything. */
const closeForNow = (database: AppDatabase) => database.close({ disableAutoOpen: false });

/**
 * Closes the database while the page is hidden, and opens it again when the page is back. What needs it meanwhile opens it
 * too (Dexie does it), and a transaction that is running ends first (IndexedDB does that). Returns the function that
 * stops it.
 */
export function releaseWhenHidden(database: AppDatabase = db): () => void {
	const isHidden = () => document.visibilityState === "hidden";
	/** This closed the database. Until then a failure to open it is the start's, which has a message of its own (A-4). */
	let isReleased = false;

	const release = async (isLast: boolean) => {
		if (!database.isOpen()) return;
		// It counts as open during an upgrade, which closing would undo. `open` waits for the end of it
		await database.open();
		// Dexie fails a transaction when the database closes between its check and its start, so that ends first. A page
		// that is being suspended has no later task
		if (!isLast) await new Promise((resolve) => setTimeout(resolve));
		if (!isHidden()) return;
		closeForNow(database);
		isReleased = true;
	};
	const reopen = async () => {
		if (!isReleased) return;
		await database.open();
		isReleased = false;
	};
	const tick = async (isLast = false) => {
		try {
			if (isReleased && database.hasFailed()) closeForNow(database);
			await (isHidden() ? release(isLast) : reopen());
		} catch {
			// The storage of a page that was suspended can fail once. The next tick tries again
			if (isReleased) closeForNow(database);
		}
	};

	let first: ReturnType<typeof setTimeout> | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	const stopTimers = () => {
		clearTimeout(first);
		clearInterval(timer);
	};
	const onVisibility = () => {
		stopTimers();
		if (!isHidden() && !isReleased) return;
		// Soon, because a phone may suspend the page at any moment, but after the draft's save has started
		first = setTimeout(() => void tick());
		timer = setInterval(() => {
			if (!isHidden() && !isReleased) stopTimers();
			else void tick();
		}, RELEASE_MS);
	};
	const onFreeze = () => void tick(true);

	onVisibility();
	document.addEventListener("visibilitychange", onVisibility);
	// Chromium says when it suspends the page
	document.addEventListener("freeze", onFreeze);
	return () => {
		stopTimers();
		document.removeEventListener("visibilitychange", onVisibility);
		document.removeEventListener("freeze", onFreeze);
	};
}
