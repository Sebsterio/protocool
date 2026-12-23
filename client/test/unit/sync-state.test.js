import { describe, expect, it } from "vitest";

import {
	describe as describeState,
	syncState,
} from "@/containers/tracker/components/sync-status/sync-state";

const synced = {
	isGuest: false,
	isSignedIn: true,
	isStopped: false,
	isRunning: false,
	hasFailed: false,
	pending: 0,
	rejected: 0,
};

describe("syncState", () => {
	it("T-11: says that sync is off in guest mode, whatever is unsent", () => {
		expect(syncState({ ...synced, isGuest: true, isSignedIn: false, pending: 3 })).toEqual({
			kind: "off",
		});
	});

	it("T-11: says that nothing syncs without a user or after the server turned a sync away", () => {
		expect(syncState({ ...synced, isSignedIn: false })).toEqual({ kind: "unconfirmed", unsent: 0 });
		expect(syncState({ ...synced, isStopped: true, pending: 1 })).toEqual({
			kind: "unconfirmed",
			unsent: 1,
		});
	});

	it("T-11: puts refused changes first, and counts the others", () => {
		for (const run of [{}, { hasFailed: true }, { isRunning: true }]) {
			const state = syncState({ ...synced, ...run, pending: 5, rejected: 2 });
			expect(state).toEqual({ kind: "refused", refused: 2, unsent: 3 });
			expect(describeState(state).detail).toContain("3 other changes aren't sent yet.");
		}
	});

	it("T-11: tells changes that wait after a failure from changes on their way", () => {
		expect(syncState({ ...synced, hasFailed: true, pending: 2 })).toEqual({
			kind: "failed",
			unsent: 2,
		});
		expect(syncState({ ...synced, hasFailed: true, isRunning: true, pending: 2 })).toEqual({
			kind: "sending",
			unsent: 2,
			isRunning: true,
		});
		expect(syncState({ ...synced, pending: 2 })).toMatchObject({
			kind: "sending",
			isRunning: false,
		});
	});

	it("T-11: doesn't show a run that only checks for other devices' changes, also after a failed one", () => {
		expect(syncState({ ...synced, isRunning: true })).toEqual({ kind: "synced", isStale: false });
		for (const isRunning of [true, false])
			expect(syncState({ ...synced, isRunning, hasFailed: true })).toEqual({
				kind: "synced",
				isStale: true,
			});
	});

	it("T-11: counts one change and several", () => {
		expect(describeState({ kind: "refused", refused: 1, unsent: 0 }).label).toBe(
			"1 change couldn't be sent"
		);
		expect(describeState({ kind: "failed", unsent: 2 }).label).toBe("2 changes not sent yet");
	});
});
