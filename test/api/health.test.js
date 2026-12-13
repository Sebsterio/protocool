// GET /api/health with a database connection. The disconnected case is in health-down.test.js.
import { describe, expect, it, vi } from "vitest";

import { api, mongoose, useDatabase } from "./helpers.js";

useDatabase();

describe("GET /api/health", () => {
	it("200 { status: ok } when the database is connected and answers a ping", async () => {
		const res = await api().get("/api/health");
		expect(res.status).toBe(200);
		expect(res.body).toEqual({ status: "ok" });
	});

	it("503 when connected but the ping fails", async () => {
		const spy = vi
			.spyOn(mongoose.connection.db, "admin")
			.mockReturnValue({ ping: () => Promise.reject(new Error("boom")) });
		try {
			const res = await api().get("/api/health");
			expect(res.status).toBe(503);
			expect(res.body).toEqual({ error: { code: "unavailable", message: "Database unavailable" } });
		} finally {
			spy.mockRestore();
		}
	});

	it("#125: waits 2000 ms for a stalled database ping, then returns 503 and clears the timeout", async () => {
		const pingStarted = Promise.withResolvers();
		const ping = Promise.withResolvers();
		const admin = vi.spyOn(mongoose.connection.db, "admin").mockReturnValue({
			ping: () => {
				pingStarted.resolve();
				return ping.promise;
			},
		});
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const schedule = vi.spyOn(globalThis, "setTimeout");
		const clear = vi.spyOn(globalThis, "clearTimeout");
		let responded = false;
		const response = api()
			.get("/api/health")
			.then((res) => {
				responded = true;
				return res;
			});
		try {
			await Promise.race([pingStarted.promise, response]);
			const timeoutIndex = schedule.mock.calls.findIndex(([, delay]) => delay === 2000);
			expect(timeoutIndex).toBeGreaterThanOrEqual(0);
			const timeout = schedule.mock.results[timeoutIndex].value;

			await vi.advanceTimersByTimeAsync(1999);
			expect(responded).toBe(false);
			expect(clear).not.toHaveBeenCalledWith(timeout);

			await vi.advanceTimersByTimeAsync(1);
			// The fake clock drops fired timers itself, so check that the route explicitly clears its handle.
			expect(clear).toHaveBeenCalledWith(timeout);
			const res = await response;
			expect(res.status).toBe(503);
			expect(res.body).toEqual({ error: { code: "unavailable", message: "Database unavailable" } });
		} finally {
			clear.mockRestore();
			schedule.mockRestore();
			vi.useRealTimers();
			admin.mockRestore();
			// Let the request finish during cleanup even if a regression prevents the timeout from firing.
			ping.resolve();
			await response.catch(() => {});
		}
	});
});
