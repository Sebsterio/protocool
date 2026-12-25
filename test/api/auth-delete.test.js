// Account deletion (M4 step 8, ADR 0024, #39): POST /api/auth/delete-user asks for the password, then deletes the
// account and everything it owns in one transaction (server/owner.ts), which the account's own writes can't outlive (#223).
import { ACCOUNT_HEADER } from "@app/shared";
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import { createLogger } from "../../server/logger.ts";
import PublicProtocol from "../../server/models/public-protocol.ts";
import SyncCounter from "../../server/models/sync-counter.ts";
import { deleteAccount } from "../../server/owner.ts";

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
	SYNC,
	archivedTargetChange,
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
	archivedTargets: 1,
	syncCounters: 1,
	publishCounters: 1,
	publicProtocols: 1,
};
const GONE = {
	user: 0,
	sessions: 0,
	accounts: 0,
	protocols: 0,
	entries: 0,
	settings: 0,
	archivedTargets: 0,
	syncCounters: 0,
	publishCounters: 0,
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
		archivedTargetChange("standard-legs", device.stamp()),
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
		archivedTargets: await collection("archivedTargets").countDocuments({ userId: id }),
		syncCounters: await collection("syncCounters").countDocuments({ userId: id }),
		publishCounters: await collection("publishCounters").countDocuments({ userId: id }),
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
		expect(res.headers["set-cookie"]).toBeUndefined(); // the browser stays a known one (#423)
		expect(await holdings(user)).toEqual(before);
		expect((await api().get("/api/auth/get-session").set("Cookie", user.token)).body.user.id).toBe(
			user.id
		);
	});

	it("#423: an attempt that is refused unchecked doesn't count: a password that is too long, or an expired session", async () => {
		const user = await registerUser();
		const attempt = (password) =>
			authed("post", DELETE, user.token).set("X-Forwarded-For", uniqueIp()).send({ password });
		expect((await attempt("a".repeat(129))).status).toBe(400);
		await collection("session").updateMany({}, { $set: { expiresAt: new Date(0) } });
		expect((await attempt(user.password)).status).toBe(401);
		expect(await collection("signInFailures").countDocuments()).toBe(0);
		expect(await collection("user").countDocuments()).toBe(1);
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
			"archivedTargets",
			"entries",
			"protocols",
			"publicProtocols",
			"publishCounters",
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
				"archivedTargets",
				"syncCounters",
				"publicProtocols",
				"publishCounters",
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
			archivedTargets: 1,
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
			archivedTargets: 1,
			syncCounters: 1,
			publishCounters: 1,
			publicProtocols: 1,
		});

		const res = await authed("post", DELETE, user.token).send({ password: user.password });
		expect(res.status).toBe(200);

		expect(await syncHoldings(user)).toEqual({
			protocols: 0,
			entries: 0,
			settings: 0,
			archivedTargets: 0,
			syncCounters: 0,
			publishCounters: 0,
			publicProtocols: 0,
		});
		expect(await syncHoldings(other)).toEqual({
			protocols: 1,
			entries: 1,
			settings: 1,
			archivedTargets: 1,
			syncCounters: 1,
			publishCounters: 1,
			publicProtocols: 1,
		});

		// Bob's records are all still there, and his published copy is the one left in the library.
		const device = createDevice(other);
		await device.pull();
		expect(device.records.size).toBe(4);
		expect(device.get("protocol", otherProtocolId).deleted).toBe(false);
		const library = (await api().get(LIBRARY)).body;
		expect(library.map((p) => p.author)).toEqual(["Bob"]);
	});

	it("#423: logs which account was deleted, by its id only, so that it can be deleted again after a restore", async () => {
		const user = await registerUser();
		const cap = capturedLogger();
		const res = await request(createApp({ logger: cap.logger }))
			.post(DELETE)
			.set("Origin", ORIGIN)
			.set("Cookie", user.token)
			.set(ACCOUNT_HEADER, user.id)
			.set("X-Forwarded-For", uniqueIp())
			.send({ password: user.password });
		expect(res.status).toBe(200);
		const lines = cap.lines();
		expect(lines.filter((l) => l.message === "Account deleted").map((l) => l.userId)).toEqual([
			user.id,
		]);
		expect(JSON.stringify(lines)).not.toContain(user.email);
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

// The order of a deletion and the account's own writes (#223). Each writer here was admitted (its session was checked)
// before the deletion, and is held at a chosen point.
describe("#223: writes that race the deletion", () => {
	const remove = (user) =>
		authed("post", DELETE, user.token)
			.set("X-Forwarded-For", uniqueIp())
			.send({ password: user.password });
	/** For what comes after a whole request, password hash included: the default second can pass on a busy machine. */
	const WAIT = { timeout: 10_000 };
	const NOT_SIGNED_IN = { error: { code: "unauthorized", message: "Not signed in" } };

	/** The two endpoints that write what an account owns, and the last model call in each one's transaction to hold. */
	const WRITERS = {
		"a push": {
			send: (user) => {
				const device = createDevice(user);
				return authed("post", SYNC, user.token).send({
					cursor: 0,
					changes: [entryChange(day(0), "standard-arms", device.stamp())],
				});
			},
			model: SyncCounter,
			method: "findOneAndUpdate",
			status: 200,
		},
		"a publish": {
			send: (user) => authed("post", LIBRARY, user.token).send(publishBody(protocolData())),
			model: PublicProtocol,
			method: "create",
			status: 201,
		},
	};

	/** Holds the first call of `object[method]`: `reached` resolves when it is made, and it goes on after `release()`. */
	function holdFirst(object, method) {
		const reached = Promise.withResolvers();
		const gate = Promise.withResolvers();
		const original = object[method].bind(object);
		const spy = vi.spyOn(object, method).mockImplementationOnce(async (...args) => {
			reached.resolve();
			await gate.promise;
			return original(...args);
		});
		return {
			reached: reached.promise,
			release: gate.resolve,
			restore: () => {
				gate.resolve();
				spy.mockRestore();
			},
		};
	}

	for (const [name, { send, model, method, status }] of Object.entries(WRITERS)) {
		it(`${name} that commits only after the deletion is refused with 401 and leaves nothing`, async () => {
			const user = await registerUser();
			// Held after the session check, before its transaction starts
			const held = holdFirst(mongoose.connection, "transaction");
			try {
				const writing = send(user).then((res) => res);
				await held.reached;
				expect((await remove(user)).status).toBe(200);
				held.release();
				const res = await writing;
				expect(res.status).toBe(401);
				expect(res.body).toEqual(NOT_SIGNED_IN);
			} finally {
				held.restore();
			}
			expect(await leftovers(user)).toEqual({});
		});

		it(`${name} in progress makes the deletion wait, and is then deleted with the rest`, async () => {
			const user = await registerUser();
			// Not the account's first write: the lock has to conflict every time
			expect((await send(user)).status).toBe(status);
			// Held inside its transaction, after it has locked the account
			const held = holdFirst(model, method);
			try {
				let answers = 0;
				const count = (res) => {
					answers++;
					return res;
				};
				const writing = send(user).then(count);
				await held.reached;
				const deletion = vi.spyOn(mongoose.connection, "transaction");
				const deleting = remove(user).then(count);
				await vi.waitFor(() => expect(deletion).toHaveBeenCalled(), WAIT);
				await new Promise((resolve) => setTimeout(resolve, 200));
				expect(answers).toBe(0);
				held.release();
				const [written, deleted] = await Promise.all([writing, deleting]);
				// The write was first, or it would be refused. The answers can come in any order: a push still reads after it
				// has committed
				expect(written.status).toBe(status);
				expect(deleted.status).toBe(200);
			} finally {
				held.restore();
				vi.restoreAllMocks();
			}
			expect(await leftovers(user)).toEqual({});
		});
	}

	it("a sign-in whose session is stored after the deletion is refused, and the session is removed", async () => {
		const user = await registerUser();
		const userId = oid(user.id);
		// Better Auth stores the session through the driver, so the deletion runs just before that insert
		const { Collection } = mongoose.mongo;
		const insertOne = Collection.prototype.insertOne;
		let deleted;
		const spy = vi.spyOn(Collection.prototype, "insertOne").mockImplementation(async function (
			doc,
			...rest
		) {
			if (this.collectionName === "session" && !deleted) {
				deleted = remove(user).then((res) => res);
				expect((await deleted).status).toBe(200);
			}
			return insertOne.call(this, doc, ...rest);
		});
		try {
			const res = await api()
				.post("/api/auth/sign-in/email")
				.set("X-Forwarded-For", uniqueIp())
				.send({ email: user.email, password: user.password });
			expect(deleted).toBeDefined();
			expect(res.status).toBe(401);
		} finally {
			spy.mockRestore();
		}
		expect(await collection("session").countDocuments({ userId })).toBe(0);
		expect(await leftovers(user)).toEqual({});
	});

	const signIn = (user) =>
		api()
			.post("/api/auth/sign-in/email")
			.set("X-Forwarded-For", uniqueIp())
			.send({ email: user.email, password: user.password });

	it("a sign-in during the deletion waits for it, and is then refused without leaving a session", async () => {
		const user = await registerUser();
		const userId = oid(user.id);
		const held = holdFirst(PublicProtocol, "deleteMany");
		try {
			const deleting = remove(user).then((res) => res);
			await held.reached;
			const signingIn = signIn(user).then((res) => res);
			await vi.waitFor(
				async () => expect(await collection("session").countDocuments({ userId })).toBe(2),
				WAIT
			);
			await new Promise((resolve) => setTimeout(resolve, 200));
			held.release();
			expect((await deleting).status).toBe(200);
			expect((await signingIn).status).toBe(401);
		} finally {
			held.restore();
		}
		expect(await leftovers(user)).toEqual({});
	});

	it("a sign-in still works when checking the account fails", async () => {
		const user = await registerUser();
		const { Collection } = mongoose.mongo;
		const updateOne = Collection.prototype.updateOne;
		let failed = false;
		const spy = vi.spyOn(Collection.prototype, "updateOne").mockImplementation(async function (
			...args
		) {
			if (this.collectionName === "user" && !failed) {
				failed = true;
				throw new Error("boom");
			}
			return updateOne.apply(this, args);
		});
		try {
			expect((await signIn(user)).status).toBe(200);
			expect(failed).toBe(true);
		} finally {
			spy.mockRestore();
		}
	});

	it("a deletion that failed leaves the account whole and can be tried again", async () => {
		const user = await registerUser();
		await seed(user);
		const spy = vi.spyOn(PublicProtocol, "deleteMany").mockRejectedValueOnce(new Error("boom"));
		try {
			expect((await remove(user)).status).toBe(500);
		} finally {
			spy.mockRestore();
		}
		expect(await holdings(user)).toEqual(FULL);
		// Still a working account: it can write
		expect((await WRITERS["a push"].send(user)).status).toBe(200);
		expect((await remove(user)).status).toBe(200);
		expect(await leftovers(user)).toEqual({});
	});

	it("deleteAccount for an account that is already gone does not fail and leaves others alone", async () => {
		const user = await registerUser();
		const other = await registerUser();
		await seed(user);
		await seed(other);
		await deleteAccount(user.id);
		expect(await holdings(user)).toEqual(GONE);
		await expect(deleteAccount(user.id)).resolves.toBeUndefined();
		expect(await holdings(other)).toEqual(FULL);
	});

	it("the field the lock writes on the user never reaches the client", async () => {
		const user = await registerUser();
		expect((await WRITERS["a push"].send(user)).status).toBe(200);
		expect(await collection("user").findOne({ _id: oid(user.id) })).toMatchObject({
			ownerWrites: expect.any(Number),
		});
		const res = await api().get("/api/auth/get-session").set("Cookie", user.token);
		expect(res.body.user.id).toBe(user.id);
		expect(JSON.stringify(res.body)).not.toContain("ownerWrites");
	});
});
