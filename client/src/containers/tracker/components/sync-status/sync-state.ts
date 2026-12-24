/** What the icon shows (T-11). */
export type SyncState =
	/** Guest mode: nothing syncs. */
	| { kind: "off" }
	/**
	 * The device holds an account's data, but the app doesn't know that its user is signed in: the session ended, the app
	 * started offline, or the server turned the last sync away. Nothing syncs until it does.
	 */
	| { kind: "unconfirmed"; unsent: number }
	/** The server refused changes: they aren't sent again before the app's next start. `unsent`: the others. */
	| { kind: "refused"; refused: number; unsent: number }
	/** The last run failed with changes left to send; the next one tries again. */
	| { kind: "failed"; unsent: number }
	/** Changes are about to be sent, or on their way. */
	| { kind: "sending"; unsent: number; isRunning: boolean }
	/** Everything on the device was sent. `isStale`: the last run failed, so changes from other devices may be missing. */
	| { kind: "synced"; isStale: boolean };

interface Facts {
	isGuest: boolean;
	isSignedIn: boolean;
	/** The server turned the last sync away, so nothing syncs by itself. */
	isStopped: boolean;
	isRunning: boolean;
	/** The last run that ended had failed. */
	hasFailed: boolean;
	/** Everything unsent, the refused changes included. */
	pending: number;
	rejected: number;
}

/** The one state to show: the first that applies. */
export function syncState(facts: Facts): SyncState {
	const { isGuest, isSignedIn, isStopped, isRunning, hasFailed, pending, rejected } = facts;
	if (isGuest) return { kind: "off" };
	if (!isSignedIn || isStopped) return { kind: "unconfirmed", unsent: pending };
	if (rejected > 0) return { kind: "refused", refused: rejected, unsent: pending - rejected };
	// Without unsent changes a run only checks for other devices' changes. That happens every minute, so it isn't shown
	if (pending === 0) return { kind: "synced", isStale: hasFailed };
	if (hasFailed && !isRunning) return { kind: "failed", unsent: pending };
	return { kind: "sending", unsent: pending, isRunning };
}

const changes = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`;

/** The icon's name, and a sentence that explains it. */
export function describe(state: SyncState): { label: string; detail: string } {
	switch (state.kind) {
		case "off":
			return { label: "Sync is off", detail: "In guest mode your data stays on this device." };
		case "unconfirmed":
			return {
				label: "Not syncing",
				detail:
					(state.unsent > 0 ? `${changes(state.unsent)} not sent yet. ` : "") +
					"The app couldn't confirm that you're signed in. Check your connection, or log in again on the Account page.",
			};
		case "refused":
			return {
				label: `${changes(state.refused)} couldn't be sent`,
				detail: `The server refused ${state.refused === 1 ? "it, so it is" : "them, so they are"} only on this device. The app tries again the next time it starts.${state.unsent > 0 ? ` ${state.unsent} other ${state.unsent === 1 ? "change isn't" : "changes aren't"} sent yet.` : ""}`,
			};
		case "failed":
			return {
				label: `${changes(state.unsent)} not sent yet`,
				detail: `The last sync failed. ${state.unsent === 1 ? "The change is" : "The changes are"} safe on this device, and the app keeps trying.`,
			};
		case "sending":
			return {
				label: `Sending ${changes(state.unsent)}`,
				detail: "Changes are sent a moment after you make them.",
			};
		case "synced":
			return {
				label: "All changes synced",
				detail: state.isStale
					? "Everything on this device was sent, but the app couldn't check for changes from your other devices."
					: "Everything on this device was sent to your account.",
			};
	}
}
