// M4 step 10 (#96), the sync service as a whole: when it runs and when it doesn't, one sync at a time, failures, the
// status the UI shows, and the sign-in merge. See push.test.ts for the API these tests fix; the extra rules fixed here:
//   - It never runs in guest mode (meta.mode "guest") or while userId() is null. userId is asked at every
//     trigger, so a later sign-in needs no restart.
//   - Triggers: on start, on the window's `online` event, `debounceMs` after the last write (the data layer's
//     `setAfterWrite` callback, called after every write), and every `intervalMs`. stop() removes all of them. While the
//     page is hidden, only unsent changes start a sync; the return starts one (#303).
//   - A request made while a sync runs queues exactly one more run, however many requests there were.
//   - A network error or a 5xx answer ends the run with status "error" and keeps what is unsent; the next trigger
//     tries again. A 401 calls onUnauthorized once and stops the AUTOMATIC triggers (they would only fail again); an
//     explicit syncNow() tries again (it is what a new sign-in calls).
//   - getSyncStatus() is "syncing" while a run is going, "error" after a failed run, "idle" otherwise.
//   - useSyncStatus() returns { status, pending, rejected } (pending = the outbox size; rejected = records the server
//     refused, set aside).
// The server's answers are scripted (support/fake-sync-server.ts). The fake itself fails a test in which two requests
// are open at once. `harness.start()` then `await syncNow()` is two runs: the one on start, and one queued behind it.
import { KEEP_SESSION_MS } from "@/api/auth.ts";
import { db } from "@/data/db.ts";
import { enqueueAll } from "@/data/local-data.ts";
import { countPending, getCursor, setCursor, setMode } from "@/data/meta.ts";
import { ensureStarter, setCurrentProtocol } from "@/data/protocols.ts";
import { getSyncStatus, syncNow, useSyncStatus } from "@/sync/sync-service.ts";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { flushIo, until } from "../support/async.ts";
import { ID_A, ID_B, TARGET_X, days, entryData, protocolData } from "../support/builders.ts";
import { saveEntry } from "../support/entries.ts";
import { fakeSyncServer, page, storedFrom } from "../support/fake-sync-server.ts";
import type { Failure } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { USER, syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const fake = fakeSyncServer();
const harness = syncHarness();
afterEach(cleanup);
afterEach(() => vi.useRealTimers());

/** What a test fakes to run the service's own timers: setImmediate stays real (fake-indexeddb and Dexie need it). */
const FAKED: ("setTimeout" | "clearTimeout" | "setInterval" | "clearInterval" | "Date")[] = [
	"setTimeout",
	"clearTimeout",
	"setInterval",
	"clearInterval",
	"Date",
];

/** The `<type>:<id>` of every change sent, in order. */
const sent = () => fake.pushes().flatMap((r) => r.changes.map((c) => `${c.type}:${c.id}`));

describe("when it runs", () => {
	it("runs a sync on start", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, storedFrom(1));
		fake.pull(1, page([], 1));
		harness.start();
		await until(() => fake.requests.length === 2 && getSyncStatus() === "idle");
		expect(sent()).toEqual([`protocol:${ID_A}`]);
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
		fake.push(0, storedFrom(1));
		fake.pull(1, page([], 1));
		await syncNow();
		expect(sent()).toEqual([`protocol:${ID_A}`]);
		expect(await countPending()).toBe(0);
	});

	it("syncNow does nothing when the service isn't started or has been stopped", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		await syncNow();
		expect(fake.requests).toEqual([]);
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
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
		fake.nothingNewAfter(0);
		harness.start();
		await syncNow();
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		window.dispatchEvent(new Event("online"));
		await until(() => fake.pushes().length === 1);
		expect(sent()).toEqual([`protocol:${ID_A}`]);
	});

	it("a short while after a write, once for a burst of writes", async () => {
		fake.nothingNewAfter(0);
		harness.start({ debounceMs: 150 });
		await syncNow();
		const settled = fake.requests.length;
		await saveProtocol(ID_A, protocolData("A"));
		await saveProtocol(ID_B, protocolData("B"));
		await flushIo();
		expect(fake.requests).toHaveLength(settled); // not yet
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(2);
		await vi.waitFor(() => expect(fake.pushes()).toHaveLength(1), { timeout: 3000, interval: 10 });
		expect(sent()).toEqual([`protocol:${ID_A}`, `protocol:${ID_B}`]);
	});

	it("ADR 0020: every interval, until stopped", async () => {
		vi.useFakeTimers({ toFake: FAKED });
		fake.nothingNewAfter(0);
		const stop = harness.start({ intervalMs: 60 });
		await syncNow();
		for (let round = 1; round <= 2; round++) {
			const before = fake.requests.length;
			await vi.advanceTimersByTimeAsync(60);
			await until(() => fake.requests.length === before + 1 && getSyncStatus() === "idle");
		}
		stop();
		await until(() => getSyncStatus() === "idle");
		const stopped = fake.requests.length;
		await vi.advanceTimersByTimeAsync(10_000); // far more than the intervals the old test waited for
		await flushIo();
		expect(fake.requests).toHaveLength(stopped);
	});

	it("#423: a sync that works keeps the session alive, once it hasn't been looked up for 12 hours", async () => {
		let lookups = 0;
		const send = globalThis.fetch;
		vi.stubGlobal("fetch", (...args: Parameters<typeof fetch>) => {
			const url = args[0] instanceof Request ? args[0].url : String(args[0]);
			if (!url.includes("/get-session")) return send(...args);
			lookups++;
			return Promise.resolve(Response.json(null));
		});
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.now() + KEEP_SESSION_MS);
		fake.pull(0, "network error");
		fake.pull(0, "network error");
		harness.start();
		await syncNow();
		expect(lookups).toBe(0);

		fake.nothingNewAfter(0);
		await syncNow();
		await syncNow();
		expect(lookups).toBe(1);
		vi.unstubAllGlobals();
	});

	it("waits 2 s after a write and then runs every 60 s (the real timing, with fake timers)", async () => {
		vi.useFakeTimers({ toFake: FAKED });
		fake.nothingNewAfter(0);
		harness.startWithDefaultTiming();
		await until(() => fake.requests.length >= 1);
		await flushIo();
		const settled = fake.requests.length;

		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		await saveProtocol(ID_A, protocolData("A"));
		await flushIo();
		await vi.advanceTimersByTimeAsync(1999);
		await flushIo();
		expect(fake.requests).toHaveLength(settled);
		await vi.advanceTimersByTimeAsync(1);
		await until(() => fake.pushes().length === 1);
		await flushIo();

		const afterWrite = fake.requests.length;
		await vi.advanceTimersByTimeAsync(57_999); // 59 999 ms since the start
		await flushIo();
		expect(fake.requests).toHaveLength(afterWrite);
		await vi.advanceTimersByTimeAsync(1); // 60 000 ms
		await until(() => fake.requests.length > afterWrite);
	});
});

describe("#303: while the page is hidden", () => {
	let visibility: DocumentVisibilityState = "visible";
	beforeEach(() => {
		visibility = "visible";
		vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
	});
	afterEach(() => vi.restoreAllMocks());
	const turn = (next: DocumentVisibilityState) => {
		visibility = next;
		document.dispatchEvent(new Event("visibilitychange"));
	};
	/** Started, and synced once, with nothing to send. */
	const startIdle = async (options = {}) => {
		vi.useFakeTimers({ toFake: FAKED });
		fake.nothingNewAfter(0);
		harness.start({ intervalMs: 60_000, debounceMs: 2000, ...options });
		await until(() => fake.requests.length === 1 && getSyncStatus() === "idle");
		await flushIo();
	};

	it("the regular check doesn't run, and the return runs one at once", async () => {
		await startIdle();
		turn("hidden");
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		window.dispatchEvent(new Event("online"));
		await flushIo();
		expect(fake.requests).toHaveLength(1);

		turn("visible");
		await until(() => fake.requests.length === 2 && getSyncStatus() === "idle");
		await flushIo();
		expect(fake.requests).toHaveLength(2);
		await vi.advanceTimersByTimeAsync(60_000);
		await until(() => fake.requests.length === 3); // the regular check goes on
	});

	it("unsent changes are sent when it is hidden, without the 2 seconds", async () => {
		await startIdle();
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		turn("hidden");
		await until(() => fake.pushes().length === 1 && getSyncStatus() === "idle");
		expect(sent()).toEqual([`protocol:${ID_A}`]);
		const settled = fake.requests.length;
		await vi.advanceTimersByTimeAsync(10_000);
		await flushIo();
		expect(fake.requests).toHaveLength(settled); // the write's own sync has nothing left to do
	});

	it("a change saved then is sent at once too", async () => {
		await startIdle();
		turn("hidden");
		await flushIo();
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		await vi.advanceTimersByTimeAsync(0);
		await until(() => fake.pushes().length === 1);
	});

	it("unsent changes are tried again every minute, until they are sent", async () => {
		await startIdle();
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, "network error");
		turn("hidden");
		await until(() => getSyncStatus() === "error");
		await flushIo();
		expect(fake.pushes()).toHaveLength(1);

		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		await vi.advanceTimersByTimeAsync(60_000);
		await until(() => fake.pushes().length === 2 && getSyncStatus() === "idle");
		await flushIo();
		const settled = fake.requests.length;
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		await flushIo();
		expect(fake.requests).toHaveLength(settled);
	});

	it("unsent changes are sent as soon as the device is online again", async () => {
		await startIdle();
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, "network error");
		turn("hidden");
		await until(() => getSyncStatus() === "error");
		await flushIo();

		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		window.dispatchEvent(new Event("online"));
		await until(() => fake.pushes().length === 2 && getSyncStatus() === "idle");
	});

	it("a stopped service no longer listens to the page", () => {
		const add = vi.spyOn(document, "addEventListener");
		const remove = vi.spyOn(document, "removeEventListener");
		fake.nothingNewAfter(0);
		harness.start()();
		const added = add.mock.calls.filter(([type]) => type === "visibilitychange");
		expect(added).toHaveLength(1);
		expect(remove.mock.calls).toEqual(added);
	});

	it("a change that the server refused doesn't count as unsent", async () => {
		await startIdle({ debounceMs: 60 * 60_000 });
		await saveProtocol(ID_A, protocolData("A"));
		await db.outbox.toCollection().modify({ rejected: true });
		turn("hidden");
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		await flushIo();
		expect(fake.requests).toHaveLength(1);
	});
});

describe("one sync at a time", () => {
	it("requests made during a sync wait for it and share one more run", async () => {
		const gate = Promise.withResolvers<void>();
		fake.pull(0, async () => {
			await gate.promise;
			return page([], 0);
		});
		fake.pull(0, page([], 0));
		harness.start(); // the run on start is the first request, held at the gate
		await until(() => fake.requests.length === 1);
		const calls = [syncNow(), syncNow(), syncNow()];
		await flushIo();
		expect(fake.requests).toHaveLength(1);
		gate.resolve();
		await Promise.all(calls);
		expect(fake.requests).toHaveLength(2); // the run on start, and one more for the three calls
	});

	it("a change written during a sync is picked up by the run it queued", async () => {
		const gate = Promise.withResolvers<void>();
		fake.pull(0, async () => {
			await gate.promise;
			return page([], 0);
		});
		harness.start();
		await until(() => fake.requests.length === 1);
		await saveProtocol(ID_A, protocolData("A"));
		const queued = syncNow();
		fake.push(0, storedFrom(1));
		fake.pull(1, page([], 1));
		gate.resolve();
		await queued;
		expect(sent()).toEqual([`protocol:${ID_A}`]);
		expect(await countPending()).toBe(0);
	});
});

describe("failures", () => {
	it("a network error keeps everything queued and sets the status to error; the next trigger retries", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, "network error");
		fake.push(0, "network error");
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(1);
		expect(await db.protocols.get(ID_A)).toMatchObject({ deleted: false, data: protocolData("A") });

		fake.push(0, storedFrom(1));
		fake.pull(1, page([], 1));
		await syncNow();
		expect(getSyncStatus()).toBe("idle");
		expect(await countPending()).toBe(0);
		// The same change each time
		const [first, second, third] = fake.pushes();
		expect(first!.changes.map((c) => c.id)).toEqual([ID_A]);
		expect(second).toEqual(first);
		expect(third).toEqual(first);
	});

	it("a server error (500) is treated the same way", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		const boom: Failure = {
			status: 500,
			body: { error: { code: "internal", message: "boom" } },
		};
		fake.push(0, boom);
		fake.push(0, boom);
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(1);
		fake.push(0, storedFrom(1));
		fake.pull(1, page([], 1));
		await syncNow();
		expect(getSyncStatus()).toBe("idle");
		expect(await countPending()).toBe(0);
	});

	it("batches the server acknowledged stay cleared when a later batch fails; the rest stays queued", async () => {
		for (const date of days(101)) await saveEntry(date, TARGET_X, entryData(date, TARGET_X));
		fake.push(0, storedFrom(1));
		fake.push(100, "network error");
		fake.push(100, "network error"); // the run syncNow queued sends only what is left
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(fake.pushes().map((r) => r.changes.length)).toEqual([100, 1, 1]);
		// Day 101, the last in date order
		expect((await db.outbox.toArray()).map((e) => e.key)).toEqual([`entry:2026-04-11:${TARGET_X}`]);
	});

	// 409: another tab signed in to another account, whose session the browser sends now
	it.each([
		["#96: a 401", 401, "unauthorized"],
		["#222: a 409", 409, "conflict"],
	] as const)(
		"%s stops the automatic triggers and calls onUnauthorized once; an explicit syncNow tries again",
		async (_, status, code) => {
			await saveProtocol(ID_A, protocolData("A"));
			fake.push(0, { status, body: { error: { code, message: "Refused" } } });
			const onUnauthorized = vi.fn();
			vi.useFakeTimers({ toFake: FAKED });
			const { result } = renderHook(() => useSyncStatus());
			harness.start({ onUnauthorized, debounceMs: 30, intervalMs: 40 });
			await until(() => onUnauthorized.mock.calls.length === 1); // the run on start gets the 401
			await until(() => result.current.isStopped);
			await saveProtocol(ID_B, protocolData("B")); // a write would schedule a sync…
			window.dispatchEvent(new Event("online")); // …and so would this
			await vi.advanceTimersByTimeAsync(10_000); // many intervals and debounces
			await flushIo();
			expect(fake.requests).toHaveLength(1);
			expect(onUnauthorized).toHaveBeenCalledTimes(1);
			expect(await countPending()).toBe(2);

			fake.push(0, storedFrom(1)); // signed in again
			fake.nothingNewAfter(2);
			await syncNow();
			expect(fake.pushes()[1]!.changes.map((c) => c.id)).toEqual([ID_A, ID_B]);
			expect(await countPending()).toBe(0);
			await until(() => !result.current.isStopped);
		}
	);
});

describe("the account a request is meant for", () => {
	it("#222: every push and pull names the account whose data the device holds", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		harness.start();
		await syncNow();
		// The push, its pull, and the pull of the queued run
		expect(fake.requests.map((r) => r.changes.length)).toEqual([1, 0, 0]);
		expect(fake.accounts).toEqual([USER, USER, USER]);
	});
});

describe("the status", () => {
	it("is idle, then syncing while a request is open, then idle again", async () => {
		const gate = Promise.withResolvers<void>();
		fake.pull(0, page([], 0));
		fake.pull(0, async () => {
			await gate.promise;
			return page([], 0);
		});
		harness.start();
		await until(() => fake.requests.length === 1 && getSyncStatus() === "idle");
		void syncNow();
		await until(() => fake.requests.length === 2);
		expect(getSyncStatus()).toBe("syncing");
		gate.resolve();
		await until(() => getSyncStatus() === "idle");
	});

	it("useSyncStatus follows the status and the number of unsent changes", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, "network error");
		fake.push(0, "network error");
		const { result } = renderHook(() => useSyncStatus());
		harness.start();
		await syncNow();
		await waitFor(() =>
			expect(result.current).toMatchObject({
				status: "error",
				hasFailed: true,
				pending: 1,
				rejected: 0,
			})
		);
		fake.push(0, storedFrom(1));
		fake.pull(1, page([], 1));
		await syncNow();
		await waitFor(() =>
			expect(result.current).toMatchObject({
				status: "idle",
				hasFailed: false,
				pending: 0,
				rejected: 0,
			})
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
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(5);
		harness.start(); // …before the sync runs
		await syncNow();

		expect(fake.pushes().map((r) => r.cursor)).toEqual([0]);
		expect(sent()).toEqual([
			`entry:2026-12-03:${TARGET_X}`,
			`entry:2026-12-04:${TARGET_X}`,
			`protocol:${ID_A}`,
			"protocol:standard",
			"settings:settings",
		]);
		expect(await countPending()).toBe(0);
		expect(await getCursor()).toBe(5);
	});
});
