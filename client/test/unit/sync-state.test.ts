import { describe, expect, it } from "vitest";

import {
	describe as describeState,
	syncState,
} from "@/containers/tracker/components/sync-status/sync-state";

const signedIn = {
	isGuest: false,
	isSignedIn: true,
	status: "idle",
	pending: 0,
	rejected: 0,
} as const;

describe("syncState (T-11)", () => {
	it("says that sync is off in guest mode, whatever is unsent", () => {
		expect(syncState({ ...signedIn, isGuest: true, isSignedIn: false, pending: 3 })).toEqual({
			kind: "off",
		});
	});

	it("says that nothing syncs without a user, also when everything was sent", () => {
		expect(syncState({ ...signedIn, isSignedIn: false })).toEqual({
			kind: "signed-out",
			unsent: 0,
		});
	});

	it("puts refused changes before a failed or a running sync", () => {
		for (const status of ["error", "syncing", "idle"] as const)
			expect(syncState({ ...signedIn, status, pending: 5, rejected: 2 })).toEqual({
				kind: "refused",
				refused: 2,
			});
	});

	it("tells changes that wait after a failure from changes on their way", () => {
		expect(syncState({ ...signedIn, status: "error", pending: 2 })).toEqual({
			kind: "failed",
			unsent: 2,
		});
		expect(syncState({ ...signedIn, status: "syncing", pending: 2 })).toEqual({
			kind: "sending",
			unsent: 2,
			isRunning: true,
		});
		expect(syncState({ ...signedIn, pending: 2 })).toMatchObject({ isRunning: false });
	});

	it("doesn't show a run that only checks for other devices' changes", () => {
		expect(syncState({ ...signedIn, status: "syncing" })).toEqual(syncState(signedIn));
		expect(syncState({ ...signedIn, status: "error" })).toEqual({ kind: "synced", isStale: true });
	});

	it("counts one change and several", () => {
		expect(describeState({ kind: "refused", refused: 1 }).label).toBe("1 change couldn't be sent");
		expect(describeState({ kind: "failed", unsent: 2 }).label).toBe("2 changes not sent yet");
	});
});
