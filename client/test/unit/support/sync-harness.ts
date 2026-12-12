// Shared setup of the sync tests: the sync service is started for the user USER, whose account the device holds, in
// account mode, and stopped after each test, once its last run has finished (a later request would reach the next test).
// Defaults keep the automatic triggers out of the way (a 60 s debounce and interval); a test that exercises a trigger
// passes its own small values. The tests drive the service with `await syncNow()`.
import { setMeta, setMode } from "@/data/meta.ts";
import { pauseSync, resumeSync, startSync } from "@/sync/sync-service.ts";
import { afterEach, beforeEach } from "vitest";

export const USER = "user-1";

type StartOptions = Parameters<typeof startSync>[0];

export function syncHarness() {
	let stop: (() => void) | undefined;
	beforeEach(async () => {
		await setMode("account");
		await setMeta("accountId", USER);
	});
	afterEach(async () => {
		stop?.();
		stop = undefined;
		await pauseSync();
		resumeSync();
	});
	return {
		start(options: Partial<StartOptions> = {}) {
			stop?.();
			stop = startSync({
				userId: () => USER,
				debounceMs: 60_000,
				intervalMs: 60_000,
				...options,
			});
			return stop;
		},
		/** Starts with the service's own timing (2 s debounce, 60 s interval), for the one test that checks the defaults. */
		startWithDefaultTiming() {
			stop?.();
			stop = startSync({ userId: () => USER });
			return stop;
		},
	};
}
