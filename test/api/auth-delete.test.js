// Account deletion (M4 step 8, ADR 0024, #39): POST /api/auth/delete-user asks for the password, clears our own
// collections in one transaction (beforeDelete), then Better Auth deletes the user, its sessions and its accounts.
import { ACCOUNT_HEADER } from "@app/shared";
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import { deleteUserData } from "../../server/auth.ts";
import { createLogger } from "../../server/logger.ts";
import PublicProtocol from "../../server/models/public-protocol.ts";
import SyncCounter from "../../server/models/sync-counter.ts";

import {
	ORIGIN,
	api,
	authed,
	cookieHeader,
	mongoose,
	registerUser,
	uniqueIp,
	useDatabase,
} from "./helpers.js";
import {
	LIBRARY,
	createDevice,
	day,
	entryChange,
	protocolChange,
	protocolData,
	publishBody,
	settingsChange,
} from "./sync-helpers.js";

useDatabase();

const DELETE = "/api/auth/delete-user";
const collection = (name) => mongoose.connection.db.collection(name);
const FULL = {
	user: 1,
	sessions: 2,
	accounts: 1,
	protocols: 1,
	entries: 1,
	settings: 1,
	syncCounters: 1,
	publicProtocols: 1,
};
const GONE = {
	user: 0,
	sessions: 0,
	accounts: 0,
	protocols: 0,
	entries: 0,
	settings: 0,
	syncCounters: 0,
	publicProtocols: 0,
};
const oid = (id) => new mongoose.Types.ObjectId(id);

/** A logger writing JSON lines into memory. */
function capturedLogger(level = "info") {
	const chunks = [];
	const stream = new Writable({
		write(chunk, _enc, cb) {
			chunks.push(chunk.toString());
			cb();
		},
	});
	return {
		logger: createLogger({ level, stream }),
		lines: () =>
			chunks
				.join("")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l)),
	};
}

/** Everything the user can have (sync records of each type, a counter, a published copy) and a second sign-in (so there are two sessions). Returns the second session's cookie. */
async function seed(user) {
	await seedSync(user);
	const second = await api()
		.post("/api/auth/sign-in/email")
		.set("X-Forwarded-For", uniqueIp())
		.send({ email: user.email, password: user.password });
	return cookieHeader(second);
}

/**
 * One sync record of each type, pushed through POST /api/sync, and a published copy of a protocol through
 * POST /api/library (M4 step 9). Returns the protocol's id.
 */
async function seedSync(user) {
	const device = createDevice(user);
	const protocolId = randomUUID();
	await device.push([
		entryChange(day(0), "standard-arms", device.stamp()),
		protocolChange(protocolId, device.stamp()),
		settingsChange(device.stamp(), protocolId),
	]);
	const published = await authed("post", LIBRARY, user.token).send(
		publishBody(protocolData({ name: `Shared by ${user.name}` }))
	);
	expect(published.status).toBe(201);
	return protocolId;
}

/** What the user has in the step 9 collections: sync records and the revision counter (by ObjectId userId), published copies (by authorId). */
async function syncHoldings(user) {
	const id = oid(user.id);
	return {
		protocols: await collection("protocols").countDocuments({ userId: id }),
		entries: await collection("entries").countDocuments({ userId: id }),
		settings: await collection("settings").countDocuments({ userId: id }),
		syncCounters: await collection("syncCounters").countDocuments({ userId: id }),
		publicProtocols: await collection("publicProtocols").countDocuments({ authorId: id }),
	};
}

/** The count of everything the user has, per collection. */
async function holdings(user) {
	const userId = oid(user.id);
	return {
		user: await collection("user").countDocuments({ _id: userId }),
		sessions: await collection("session").countDocuments({ userId }),
		accounts: await collection("account").countDocuments({ userId }),
		...(await syncHoldings(user)),
	};
}

/**
 * Every collection's documents that mention the user: a JSON text search of each document for the id (string or
 * ObjectId, in any field) or the email. Returns `{ collection: count }` for the ones that do.
 */
async function leftovers(user) {
	const db = mongoose.connection.db;
	const found = {};
	for (const { name } of await db.listCollections().toArray()) {
		const docs = await db.collection(name).find({}).toArray();
		const hits = docs.filter((doc) => {
			const text = JSON.stringify(doc).toLowerCase();
			return text.includes(user.id.toLowerCase()) || text.includes(user.email.toLowerCase());
		});
		if (hits.length) found[name] = hits.length;
	}
	return found;
}

describe("POST /api/auth/delete-user", () => {
	it("401 without a session", async () => {
		const user = await registerUser();
		const res = await api().post(DELETE).send({ password: user.password });
		expect(res.status).toBe(401);
		expect(await collection("user").countDocuments()).toBe(1);
	});

	it("400 without a password, even with a fresh session; nothing is deleted", async () => {
		const user = await registerUser();
		await seed(user);
		const before = await holdings(user);
		// Each attempt from its own IP: deletion is limited to 3 per 10 s per IP (auth-rate-limit.test.js).
		for (const body of [{}, { password: "" }, { password: null }, { password: { $ne: null } }]) {
			const res = await authed("post", DELETE, user.token)
				.set("X-Forwarded-For", uniqueIp())
				.send(body);
			expect(res.status).toBe(400);
		}
		const none = await authed("post", DELETE, user.token)
			.set("X-Forwarded-For", uniqueIp())
			.send({});
		expect(none.body).toEqual({ message: "Password is required to delete the account" });
		expect(await holdings(user)).toEqual(before);
		expect(before).toEqual(FULL);
	});

	it("400 INVALID_PASSWORD for a wrong password; nothing is deleted and the session stays", async () => {
		const user = await registerUser();
		await seed(user);
		const before = await holdings(user);
		const res = await authed("post", DELETE, user.token).send({ password: "wrong-password" });
		expect(res.status).toBe(400);
		expect(res.body).toEqual({ message: "Invalid password", code: "INVALID_PASSWORD" });
		expect(await holdings(user)).toEqual(before);
		expect((await api().get("/api/auth/get-session").set("Cookie", user.token)).body.user.id).toBe(
			user.id
		);
	});

	it("200 { success: true }; the user, sessions, accounts, sync records, revision counter and published copies are gone", async () => {
		const user = await registerUser();
		const second = await seed(user);
		const res = await authed("post", DELETE, user.token).send({ password: user.password });
		expect(res.status).toBe(200);
		expect(res.body).toEqual({ success: true, message: "User deleted" });
		expect(res.headers["set-cookie"].join("\n")).toMatch(/better-auth\.session_token=; Max-Age=0/);

		expect(await holdings(user)).toEqual(GONE);
		// Neither cookie works any more, and the account can't sign in.
		for (const cookie of [user.token, second]) {
			expect((await api().get("/api/auth/get-session").set("Cookie", cookie)).body).toBeNull();
			expect((await authed("post", "/api/sync", cookie).send({})).status).toBe(401);
		}
		const again = await api()
			.post("/api/auth/sign-in/email")
			.set("X-Forwarded-For", uniqueIp())
			.send({ email: user.email, password: user.password });
		expect(again.status).toBe(401);
		// The email is free to register again.
		await registerUser({ email: user.email });
	});

	it("leaves other users' data alone", async () => {
		const user = await registerUser({ name: "Ann" });
		const other = await registerUser();
		await seed(user);
		await seed(other);

		const res = await authed("post", DELETE, user.token).send({ password: user.password });
		expect(res.status).toBe(200);

		expect(await holdings(other)).toEqual(FULL);
		expect((await api().get(LIBRARY)).body).toHaveLength(1);
	});

	// https://github.com/Sebsterio/protocool/issues/39
	it("#39: no document in any collection mentions the user's id or email afterwards", async () => {
		const user = await registerUser({ name: "Ann" });
		await seed(user);
		// A bystander, so the scan can't pass just because the database is empty.
		const bystander = await registerUser();
		await seed(bystander);

		// The scan finds the user where it should before the deletion, in every collection that holds user data: the sync
		// records, their revision counter and the published copy.
		const before = await leftovers(user);
		expect(Object.keys(before).sort()).toEqual([
			"account",
			"entries",
			"protocols",
			"publicProtocols",
			"session",
			"settings",
			"syncCounters",
			"user",
		]);

		const res = await authed("post", DELETE, user.token).send({ password: user.password });
		expect(res.status).toBe(200);

		const collections = (await mongoose.connection.db.listCollections().toArray()).map(
			(c) => c.name
		);
		expect(collections).toEqual(
			expect.arrayContaining([
				"user",
				"session",
				"account",
				"verification",
				"rateLimit",
				"protocols",
				"entries",
				"settings",
				"syncCounters",
				"publicProtocols",
			])
		);
		expect(await leftovers(user)).toEqual({});
		// The bystander is untouched.
		expect(await leftovers(bystander)).toMatchObject({
			user: 1,
			session: 2,
			account: 1,
			protocols: 1,
			entries: 1,
			settings: 1,
			syncCounters: 1,
			publicProtocols: 1,
		});
	});

	it("deletes the user's sync records, revision counter and published copies; another user's survive and still sync", async () => {
		const user = await registerUser({ name: "Ann" });
		const other = await registerUser({ name: "Bob" });
		await seedSync(user);
		const otherProtocolId = await seedSync(other);
		expect(await syncHoldings(user)).toEqual({
			protocols: 1,
			entries: 1,
			settings: 1,
			syncCounters: 1,
			publicProtocols: 1,
		});

		const res = await authed("post", DELETE, user.token).send({ password: user.password });
		expect(res.status).toBe(200);

		expect(await syncHoldings(user)).toEqual({
			protocols: 0,
			entries: 0,
			settings: 0,
			syncCounters: 0,
			publicProtocols: 0,
		});
		expect(await syncHoldings(other)).toEqual({
			protocols: 1,
			entries: 1,
			settings: 1,
			syncCounters: 1,
			publicProtocols: 1,
		});

		// Bob's records are all still there, and his published copy is the one left in the library.
		const device = createDevice(other);
		await device.pull();
		expect(device.records.size).toBe(3);
		expect(device.get("protocol", otherProtocolId).deleted).toBe(false);
		const library = (await api().get(LIBRARY)).body;
		expect(library.map((p) => p.author)).toEqual(["Bob"]);
	});

	it("is one transaction: when a collection fails partway, nothing was deleted and the user stays; the answer is our JSON 500, logged through pino", async () => {
		const user = await registerUser();
		await seed(user);
		const before = await holdings(user);
		const cap = capturedLogger();
		const app = createApp({ logger: cap.logger });
		const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
		// The revision counter is cleared after the sync records: its failure must roll back what was already deleted.
		const spy = vi
			.spyOn(SyncCounter, "deleteMany")
			.mockRejectedValue(new Error("boom: secret internals"));
		try {
			const res = await request(app)
				.post(DELETE)
				.set("Origin", ORIGIN)
				.set("Cookie", user.token)
				.set(ACCOUNT_HEADER, user.id)
				.set("X-Forwarded-For", uniqueIp())
				.send({ password: user.password });
			expect(spy).toHaveBeenCalled();
			// Not Better Auth's own error, so its answer is ours: the JSON 500 with no internals.
			expect(res.status).toBe(500);
			expect(res.headers["content-type"]).toMatch(/application\/json/);
			expect(res.body).toEqual({ error: { code: "internal", message: "Something went wrong" } });
			expect(res.text).not.toContain("boom");
			// Logged through pino at error level, with the request id; nothing went to console.error.
			const logged = cap
				.lines()
				.filter((l) => l.level === 50 && String(l.err?.message).includes("boom: secret internals"));
			expect(logged.length).toBeGreaterThan(0);
			expect(logged[0].req.id).toEqual(expect.any(String));
			expect(consoleError).not.toHaveBeenCalled();
		} finally {
			spy.mockRestore();
			consoleError.mockRestore();
		}
		expect(await holdings(user)).toEqual(before);
		expect((await api().get("/api/auth/get-session").set("Cookie", user.token)).body.user.id).toBe(
			user.id
		);
	});

	// Review of #127: the published copies are now cleared last, after the sync records.
	it("is one transaction with the sync data too: when the published copies fail to delete, every collection keeps its documents", async () => {
		const user = await registerUser();
		await seed(user);
		const before = await holdings(user);
		expect(before).toEqual(FULL);
		const spy = vi.spyOn(PublicProtocol, "deleteMany").mockRejectedValue(new Error("boom"));
		try {
			const res = await api()
				.post(DELETE)
				.set("Cookie", user.token)
				.set(ACCOUNT_HEADER, user.id)
				.set("X-Forwarded-For", uniqueIp())
				.send({ password: user.password });
			expect(spy).toHaveBeenCalled();
			expect(res.status).toBe(500);
		} finally {
			spy.mockRestore();
		}
		expect(await holdings(user)).toEqual(before);
	});
});

describe("afterDelete (a row written between our deletion and Better Auth's)", () => {
	// Best effort (review of #123): the account is already gone when afterDelete runs, so its failure is logged and the
	// deletion still answers 200 (with the cookie-clearing Set-Cookie), not a 500 that looks like a failed deletion.
	it("a failing second pass is logged through pino, and the deletion still answers 200", async () => {
		const user = await registerUser();
		await seed(user);
		const cap = capturedLogger();
		const app = createApp({ logger: cap.logger });
		const original = mongoose.connection.transaction.bind(mongoose.connection);
		let calls = 0;
		const spy = vi
			.spyOn(mongoose.connection, "transaction")
			.mockImplementation(async (fn, options) => {
				calls += 1;
				if (calls === 2) throw new Error("boom: second pass");
				return original(fn, options);
			});
		try {
			const res = await request(app)
				.post(DELETE)
				.set("Origin", ORIGIN)
				.set("Cookie", user.token)
				.set(ACCOUNT_HEADER, user.id)
				.set("X-Forwarded-For", uniqueIp())
				.send({ password: user.password });
			expect(res.status).toBe(200);
			expect(String(res.headers["set-cookie"])).toMatch(/session_token=;/);
			expect(calls).toBe(2);
			const logged = cap
				.lines()
				.filter((l) => l.level === 50 && String(l.err?.message).includes("boom: second pass"));
			expect(logged).toHaveLength(1);
		} finally {
			spy.mockRestore();
		}
		expect(await leftovers(user)).toEqual({});
	});

	// The race, staged deterministically: the first deleteUserData transaction (beforeDelete) commits, and then, before
	// Better Auth deletes the user, "another session" writes records for the user. Only the second run, in afterDelete,
	// can remove them.
	it("removes a sync record another session wrote after the first deletion", async () => {
		const user = await registerUser();
		const original = mongoose.connection.transaction.bind(mongoose.connection);
		let calls = 0;
		const spy = vi
			.spyOn(mongoose.connection, "transaction")
			.mockImplementation(async (fn, options) => {
				calls += 1;
				const result = await original(fn, options);
				// Written directly: going through /api/sync would run a transaction of its own, and the spy counts those.
				if (calls === 1) {
					const userId = oid(user.id);
					const stamp = "001796358870123:00000:00000000000000aa";
					await collection("protocols").insertOne({
						userId,
						id: "raced",
						hlc: stamp,
						rev: 1,
						deleted: false,
						data: {},
					});
					await collection("syncCounters").insertOne({ userId, rev: 1 });
					await collection("publicProtocols").insertOne({
						id: randomUUID(),
						authorId: userId,
						author: "Raced",
						name: "R",
						description: "",
						targets: [],
						sources: [],
						allowRepublish: true,
						publishedAt: new Date(),
					});
				}
				return result;
			});
		try {
			const res = await authed("post", DELETE, user.token)
				.set("X-Forwarded-For", uniqueIp())
				.send({ password: user.password });
			expect(res.status).toBe(200);
			expect(calls).toBe(2);
		} finally {
			spy.mockRestore();
		}
		expect(await syncHoldings(user)).toEqual({
			protocols: 0,
			entries: 0,
			settings: 0,
			syncCounters: 0,
			publicProtocols: 0,
		});
		expect(await leftovers(user)).toEqual({});
	});

	it("deleteUserData is idempotent: a second call, or one for a user with nothing, does not fail and leaves others alone", async () => {
		const user = await registerUser();
		const other = await registerUser();
		await seed(user);
		await seed(other);
		await deleteUserData(user.id);
		expect(await syncHoldings(user)).toEqual({
			protocols: 0,
			entries: 0,
			settings: 0,
			syncCounters: 0,
			publicProtocols: 0,
		});
		await expect(deleteUserData(user.id)).resolves.toBeUndefined();
		await expect(
			deleteUserData(oid(String(new mongoose.Types.ObjectId())).toString())
		).resolves.toBeUndefined();
		// Our collections only: the account itself is Better Auth's to delete.
		expect(await holdings(user)).toMatchObject({ user: 1, accounts: 1, protocols: 0, entries: 0 });
		expect(await holdings(other)).toEqual(FULL);
	});
});
