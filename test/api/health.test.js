// GET /api/health with a database connection. The disconnected case is in health-down.test.js.
import pino from "pino";
import request from "supertest";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import { createIndexCheck } from "../../server/indexes.ts";
import SyncCounter from "../../server/models/sync-counter.ts";

import { api, mongoose, useDatabase } from "./helpers.js";

useDatabase();

/** The first answer that isn't 503: creating the indexes can take longer than one request waits. */
const firstAnswer = (app) =>
	vi.waitFor(
		async () => {
			const res = await request(app).get("/api/health");
			expect(res.status).not.toBe(503);
			return res;
		},
		{ timeout: 10_000 }
	);

describe("GET /api/health", () => {
	it("200 { status: ok } when the database is connected and answers a ping", async () => {
		const res = await firstAnswer(createApp({ logger: pino({ level: "silent" }) }));
		expect(res.status).toBe(200);
		expect(res.body).toEqual({ status: "ok" });
	});

	it("#423: a database that fails after it was ready is logged as an error", async () => {
		const levels = [];
		const logger = pino({}, { write: (line) => levels.push(JSON.parse(line).level) });
		const app = createApp({ logger });
		await firstAnswer(app);
		vi.spyOn(mongoose.connection.db, "admin").mockImplementation(() => {
			throw new Error("gone");
		});
		onTestFinished(() => vi.restoreAllMocks());
		await request(app).get("/api/health").expect(503);
		expect(levels.at(-1)).toBe(pino.levels.values.error);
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
			expect((await firstAnswer(app)).status).toBe(200);
			expect(await indexNames()).toMatchObject({
				user: ["_id_", "user_email_uidx"],
				session: expect.arrayContaining(["session_token_uidx", "session_userId_idx"]),
				account: expect.arrayContaining(["account_userId_idx"]),
				rateLimit: ["_id_", "rateLimit_key_uidx"],
				verification: expect.arrayContaining(["verification_identifier_idx"]),
			});
			// A-39: a login that nobody uses goes away by itself too
			const logins = await mongoose.connection.collection("session").indexes();
			expect(logins).toContainEqual(
				expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 })
			);
			// #468: links to set a new password go away by themselves
			const links = await mongoose.connection.collection("verification").indexes();
			expect(links).toContainEqual(
				expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 })
			);
		});

		it("A-39: a start removes the IP addresses that old limits left behind", async () => {
			const counts = mongoose.connection.collection("rateLimit");
			const row = (key, age) => ({ key, count: 1, lastRequest: Date.now() - age });
			await counts.insertMany([row("old", 2 * 3_600_000), row("new", 1000)]);
			await firstAnswer(createApp({ logger: pino({ level: "silent" }) }));
			await vi.waitFor(async () =>
				expect((await counts.find({}).toArray()).map(({ key }) => key)).toEqual(["new"])
			);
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

		it("waits for each of a collection's indexes, not only for the first", async () => {
			const { db } = mongoose.connection;
			await db.dropDatabase();
			// Stands in for Better Auth, which creates them all at once
			const create = ([collection, field, name]) =>
				db.collection(collection).createIndex({ [field]: 1 }, { name });
			await Promise.all(
				[
					["user", "email", "user_email_uidx"],
					["session", "userId", "session_userId_idx"],
					["account", "userId", "account_userId_idx"],
					["rateLimit", "key", "rateLimit_key_uidx"],
					["verification", "identifier", "verification_identifier_idx"],
				].map(create)
			);
			let isDone = false;
			const done = createIndexCheck(() => ({}), pino({ level: "silent" }))().then(() => {
				isDone = true;
			});
			await new Promise((resolve) => setTimeout(resolve, 300)); // several looks
			expect(isDone).toBe(false);
			await create(["session", "token", "session_token_uidx"]);
			await done;
		});

		it("gives up on indexes that never come, and logs that once", async () => {
			await mongoose.connection.dropDatabase();
			const logger = pino({ level: "silent" });
			const error = vi.spyOn(logger, "error");
			const check = createIndexCheck(() => ({}), logger, 200);
			await Promise.all([check(), check()]);
			await check();
			expect(error.mock.calls).toEqual([
				[
					{ missing: expect.arrayContaining(["user_email_uidx", "session_token_uidx"]) },
					"The database's indexes aren't there yet; starting without them",
				],
			]);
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
