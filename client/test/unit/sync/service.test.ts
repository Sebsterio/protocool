// M4 step 10 (#96), the sync service as a whole: when it runs and when it doesn't, one sync at a time, failures, the
// status the UI shows, and the sign-in merge. See push.test.ts for the API these tests fix; the extra rules fixed here:
//   - It never runs in guest mode (meta.mode "guest") or while userId() is null. userId is asked at every
//     trigger, so a later sign-in needs no restart.
//   - Triggers: on start, on the window's `online` event, `debounceMs` after the last write (scheduleSync, called by the
//     data layer after every write), and every `intervalMs`. stop() removes all of them.
//   - A request made while a sync runs queues exactly one more run, however many requests there were.
//   - A network error or a 5xx answer ends the run with status "error" and keeps what is unsent; the next trigger
//     tries again. A 401 calls onUnauthorized once and stops the AUTOMATIC triggers (they would only fail again); an
//     explicit syncNow() tries again (it is what a new sign-in calls).
//   - getSyncStatus() is "syncing" while a run is going, "error" after a failed run, "idle" otherwise.
//   - useSyncStatus() returns { status, pending, rejected } (pending = the outbox size; rejected = records the server
//     refused, set aside).
import { db } from "@/data/db.ts";
import { saveEntry } from "@/data/entries.ts";
import { enqueueAll } from "@/data/local-data.ts";
import { countPending, getCursor, setCursor, setMode } from "@/data/meta.ts";
import { ensureStarter, setCurrentProtocol } from "@/data/protocols.ts";
import { getSyncStatus, syncNow, useSyncStatus } from "@/sync/sync-service.ts";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { flushIo, until } from "../support/async.ts";
import { ID_A, ID_B, TARGET_X, days, entryData, protocolData } from "../support/builders.ts";
import { fakeSyncServer } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { USER, syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const { fake, msw } = fakeSyncServer();
const harness = syncHarness();
afterEach(cleanup);

const unauthorized = () =>
	HttpResponse.json({ error: { message: "Not signed in" } }, { status: 401 });

describe("when it runs", () => {
	it("runs a sync on start", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		harness.start();
		await until(() => fake.records.size === 1);
		await until(() => getSyncStatus() === "idle" && fake.inflight === 0);
		expect(await countPending()).toBe(0);
	});

	it("never in guest mode: no request, and the changes stay queued", async () => {
		await setMode("guest");
		await saveProtocol(ID_A, protocolData("A"));
		harness.start();
		await syncNow();
		window.dispatchEvent(new Event("online"));
		await flushIo();
		expect(fake.requests).toEqual([]);
		expect(await countPending()).toBe(1);
	});

	it("never while signed out, then syncs once signed in, without a restart", async () => {
		let signedIn = false;
		await saveProtocol(ID_A, protocolData("A"));
		harness.start({ userId: () => (signedIn ? USER : null) });
		await syncNow();
		window.dispatchEvent(new Event("online"));
		await flushIo();
		expect(fake.requests).toEqual([]);
		expect(await countPending()).toBe(1);
		signedIn = true;
		await syncNow();
		expect(fake.records.size).toBe(1);
		expect(await countPending()).toBe(0);
	});

	it("syncNow does nothing when the service isn't started or has been stopped", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		await syncNow();
		const stop = harness.start();
		await syncNow();
		stop();
		const settled = fake.requests.length;
		await saveProtocol(ID_B, protocolData("B"));
		await syncNow();
		window.dispatchEvent(new Event("online"));
		await flushIo();
		expect(fake.requests).toHaveLength(settled);
		expect(await countPending()).toBe(1);
	});

	it("on the window's online event", async () => {
		harness.start();
		await syncNow();
		await saveProtocol(ID_A, protocolData("A"));
		window.dispatchEvent(new Event("online"));
		await until(() => fake.records.size === 1);
	});

	it("a short while after a write, once for a burst of writes", async () => {
		harness.start({ debounceMs: 150 });
		await syncNow();
		const settled = fake.requests.length;
		await saveProtocol(ID_A, protocolData("A"));
		await saveProtocol(ID_B, protocolData("B"));
		await flushIo();
		expect(fake.requests).toHaveLength(settled); // not yet
		await vi.waitFor(() => expect(fake.records.size).toBe(2), { timeout: 3000, interval: 10 });
		expect(fake.pushes()).toHaveLength(1);
		expect(fake.pushes()[0]!.changes).toHaveLength(2);
	});

	it("every interval, until stopped", async () => {
		const stop = harness.start({ intervalMs: 60 });
		await syncNow();
		const settled = fake.requests.length;
		await vi.waitFor(() => expect(fake.requests.length).toBeGreaterThanOrEqual(settled + 2), {
			timeout: 3000,
			interval: 10,
		});
		stop();
		await vi.waitFor(() => expect(fake.inflight).toBe(0));
		const stopped = fake.requests.length;
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(fake.requests).toHaveLength(stopped);
	});

	it("waits 2 s after a write and then runs every 60 s (the real timing, with fake timers)", async () => {
		vi.useFakeTimers({
			toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
		});
		try {
			harness.startWithDefaultTiming();
			await until(() => fake.requests.length >= 1);
			await flushIo();
			const settled = fake.requests.length;

			await saveProtocol(ID_A, protocolData("A"));
			await flushIo();
			await vi.advanceTimersByTimeAsync(1999);
			await flushIo();
			expect(fake.requests).toHaveLength(settled);
			await vi.advanceTimersByTimeAsync(1);
			await until(() => fake.records.size === 1);
			await flushIo();

			const afterWrite = fake.requests.length;
			await vi.advanceTimersByTimeAsync(57_999); // 59 999 ms since the start
			await flushIo();
			expect(fake.requests).toHaveLength(afterWrite);
			await vi.advanceTimersByTimeAsync(1); // 60 000 ms
			await until(() => fake.requests.length > afterWrite);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("one sync at a time", () => {
	it("requests made during a sync wait for it and share one more run", async () => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		fake.beforeRespond = async (_request, index) => {
			if (index === 0) await gate;
		};
		harness.start(); // the run on start is the first request, held at the gate
		await until(() => fake.inflight === 1);
		const calls = [syncNow(), syncNow(), syncNow()];
		await flushIo();
		expect(fake.inflight).toBe(1);
		expect(fake.requests).toHaveLength(1);
		release();
		await Promise.all(calls);
		expect(fake.maxInflight).toBe(1);
		expect(fake.requests).toHaveLength(2); // the run on start, and one more for the three calls
	});

	it("a change written during a sync is picked up by the run it queued", async () => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		fake.beforeRespond = async (_request, index) => {
			if (index === 0) await gate;
		};
		harness.start();
		await until(() => fake.inflight === 1);
		await saveProtocol(ID_A, protocolData("A"));
		const queued = syncNow();
		release();
		await queued;
		expect(fake.records.has(`protocol:${ID_A}`)).toBe(true);
		expect(await countPending()).toBe(0);
	});
});

describe("failures", () => {
	it("a network error keeps everything queued and sets the status to error; the next trigger retries", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		msw.use(http.post("*/api/sync", () => HttpResponse.error()));
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(1);
		expect(await db.protocols.get(ID_A)).toMatchObject({ deleted: false, data: protocolData("A") });

		msw.resetHandlers();
		await syncNow();
		expect(getSyncStatus()).toBe("idle");
		expect(await countPending()).toBe(0);
		expect(fake.records.size).toBe(1);
	});

	it("a server error (500) is treated the same way", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		msw.use(
			http.post("*/api/sync", () =>
				HttpResponse.json({ error: { message: "boom" } }, { status: 500 })
			)
		);
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(1);
		msw.resetHandlers();
		await syncNow();
		expect(getSyncStatus()).toBe("idle");
		expect(fake.records.size).toBe(1);
	});

	it("batches the server acknowledged stay cleared when a later batch fails; the rest stays queued", async () => {
		for (const date of days(101)) await saveEntry(date, TARGET_X, entryData(date, TARGET_X));
		let calls = 0;
		msw.use(
			http.post("*/api/sync", (info) => (++calls === 1 ? fake.handle(info) : HttpResponse.error()))
		);
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(fake.records.size).toBe(100);
		expect(await countPending()).toBe(1);
	});

	it("a 401 stops the automatic triggers and calls onUnauthorized once; an explicit syncNow tries again", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		let hits = 0;
		msw.use(
			http.post("*/api/sync", () => {
				hits++;
				return unauthorized();
			})
		);
		const onUnauthorized = vi.fn();
		harness.start({ onUnauthorized, debounceMs: 30, intervalMs: 40 });
		await vi.waitFor(() => expect(onUnauthorized).toHaveBeenCalledTimes(1), {
			timeout: 3000,
			interval: 10,
		});
		await saveProtocol(ID_B, protocolData("B")); // a write would schedule a sync…
		window.dispatchEvent(new Event("online")); // …and so would this
		await new Promise((resolve) => setTimeout(resolve, 250)); // several intervals and debounces
		expect(hits).toBe(1);
		expect(onUnauthorized).toHaveBeenCalledTimes(1);
		expect(await countPending()).toBe(2);

		msw.resetHandlers(); // signed in again
		await syncNow();
		expect(fake.records.size).toBe(2);
		expect(await countPending()).toBe(0);
	});
});

describe("the status", () => {
	it("is idle, then syncing while a request is open, then idle again", async () => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		fake.beforeRespond = async (_request, index) => {
			if (index === 0) await gate;
		};
		harness.start();
		await until(() => getSyncStatus() === "syncing");
		release();
		await until(() => getSyncStatus() === "idle" && fake.inflight === 0);
	});

	it("useSyncStatus follows the status and the number of unsent changes", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		msw.use(http.post("*/api/sync", () => HttpResponse.error()));
		const { result } = renderHook(() => useSyncStatus());
		harness.start();
		await syncNow();
		await waitFor(() =>
			expect(result.current).toEqual({ status: "error", pending: 1, rejected: 0 })
		);
		msw.resetHandlers();
		await syncNow();
		await waitFor(() =>
			expect(result.current).toEqual({ status: "idle", pending: 0, rejected: 0 })
		);
	});
});

describe("signing in with local data (merge)", () => {
	it("enqueueAll then a sync pushes every local record, with cursor 0", async () => {
		await setMode("guest");
		await ensureStarter();
		await saveProtocol(ID_A, protocolData("Mine"));
		await setCurrentProtocol(ID_A);
		await saveEntry("2026-12-03", TARGET_X, entryData("2026-12-03", TARGET_X));
		await saveEntry("2026-12-04", TARGET_X, entryData("2026-12-04", TARGET_X));
		await db.outbox.clear(); // pretend the earlier changes were already dealt with
		await setCursor(12);

		await enqueueAll(); // what sign-in and sign-up do…
		await setMode("account");
		harness.start(); // …before the sync runs
		await syncNow();

		expect(fake.pushes()[0]!.cursor).toBe(0);
		expect([...fake.records.keys()].sort()).toEqual([
			`entry:2026-12-03:${TARGET_X}`,
			`entry:2026-12-04:${TARGET_X}`,
			`protocol:${ID_A}`,
			"protocol:standard",
			"settings:settings",
		]);
		expect(await countPending()).toBe(0);
		expect(await getCursor()).toBe(fake.counter);
	});
});
