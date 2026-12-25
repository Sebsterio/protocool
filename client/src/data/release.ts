// A new version of the app can't upgrade the database while another tab holds it open in the old version. That tab is
// asked to let go (Dexie does it), but a phone suspends the tabs in the background, so the question isn't answered and
// the new version never starts. So a hidden tab doesn't keep the database open.
import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";

/** How often a hidden tab lets go of the database: a sync or a draft that is saved late opens it again. */
export const RELEASE_MS = 1000;

/**
 * Closes the database while the page is hidden. Whatever needs it opens it again (Dexie does it), and a transaction that
 * is running ends first (IndexedDB does that). Returns the function that stops it.
 */
export function releaseWhenHidden(database: AppDatabase = db): () => void {
	const isHidden = () => document.visibilityState === "hidden";
	const release = async () => {
		if (!database.isOpen()) return;
		// It counts as open during an upgrade, which closing would undo. `open` waits for the end of it
		await database.open();
		if (isHidden()) database.close({ disableAutoOpen: false });
	};
	// One that fails to open is for the parts that read it (A-4)
	const tick = () => void release().catch(() => undefined);

	let timer: ReturnType<typeof setInterval> | undefined;
	const onVisibility = () => {
		clearInterval(timer);
		if (isHidden()) timer = setInterval(tick, RELEASE_MS);
	};
	onVisibility();
	document.addEventListener("visibilitychange", onVisibility);
	// The last chance before the browser suspends the page, where it says so (Chromium)
	document.addEventListener("freeze", tick);
	return () => {
		clearInterval(timer);
		document.removeEventListener("visibilitychange", onVisibility);
		document.removeEventListener("freeze", tick);
	};
}
