// GET /api/health with a database connection. The disconnected case is in health-down.test.js.
import pino from "pino";
import request from "supertest";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import SyncCounter from "../../server/models/sync-counter.ts";

import { api, mongoose, useDatabase } from "./helpers.js";

useDatabase();

describe("GET /api/health", () => {
	it("200 { status: ok } when the database is connected and answers a ping", async () => {
		const res = await api().get("/api/health");
		expect(res.status).toBe(200);
		expect(res.body).toEqual({ status: "ok" });
	});

	describe("#356: the indexes", () => {
		const indexNames = async () => {
			const { db } = mongoose.connection;
			const names = (await db.listCollections().toArray()).map(({ name }) => name);
			const lists = names.map(async (name) => [
				name,
				(await db.collection(name).indexes()).map((index) => index.name),
			]);
			return Object.fromEntries(await Promise.all(lists));
		};

		it("exist by the first 200 on a new database, Better Auth's too", async () => {
			await mongoose.connection.dropDatabase();
			// Only what this app builds: Mongoose creates its own once per model
			await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
			const app = createApp({ logger: pino({ level: "silent" }) });
			expect((await request(app).get("/api/health")).status).toBe(200);
			expect(await indexNames()).toMatchObject({
				user: ["_id_", "user_email_uidx"],
				session: expect.arrayContaining(["session_token_uidx"]),
				account: expect.arrayContaining(["account_userId_idx"]),
				rateLimit: ["_id_", "rateLimit_key_uidx"],
			});
		});

		it("answers 503 while one is being created", async () => {
			const created = Promise.withResolvers();
			const init = vi.spyOn(SyncCounter, "init").mockReturnValue(created.promise);
			onTestFinished(() => init.mockRestore());
			const app = createApp({ logger: pino({ level: "silent" }) });
			expect((await request(app).get("/api/health")).status).toBe(503);
			created.resolve();
			expect((await request(app).get("/api/health")).status).toBe(200);
		});

		it("one that can't be created is logged as an error, once, and the server starts all the same", async () => {
			const init = vi.spyOn(SyncCounter, "init").mockRejectedValue(new Error("no rights"));
			onTestFinished(() => init.mockRestore());
			const logger = pino({ level: "silent" });
			const error = vi.spyOn(logger, "error");
			const app = createApp({ logger });
			for (let i = 0; i < 2; i++) expect((await request(app).get("/api/health")).status).toBe(200);
			expect(error.mock.calls).toEqual([
				[{ err: new Error("no rights") }, "Creating the database's indexes failed"],
			]);
		});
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
