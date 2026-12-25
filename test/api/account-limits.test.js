// #134: what one account may use: synced data, published copies and requests per minute (server/limits.ts).
import { ACCOUNT_HEADER, SYNC_LIMITS } from "@app/shared";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import { RECORD_OVERHEAD_BYTES, TIERS, limitsOf } from "../../server/limits.ts";
import { createLogger } from "../../server/logger.ts";
import { createRateLimiter, networkOf } from "../../server/rate-limit.ts";

import { ORIGIN, api, authed, mongoose, registerUser, useDatabase } from "./helpers.js";
import {
	LIBRARY,
	day,
	entryChange,
	post,
	protocolData,
	publishBody,
	refOf,
	stampAt,
	targetData,
	tombstone,
} from "./sync-helpers.js";

useDatabase();

const {
	maxSyncBytes: MAX_SYNC_BYTES,
	maxPublished: MAX_PUBLISHED,
	maxPublishedPerDay: MAX_PUBLISHED_PER_DAY,
} = TIERS.standard;
const raw = (name) => mongoose.connection.db.collection(name);
const TARGET = "standard-arms";
const sizeOf = (change) => RECORD_OVERHEAD_BYTES + Buffer.byteLength(JSON.stringify(change.data));
const T = Date.now() - 60_000;
/** A new entry on its own day, with notes of this length. */
const entry = (n, { notes = 0, ms = 0 } = {}) =>
	entryChange(day(n), TARGET, stampAt(T + ms), notes ? { notes: "é".repeat(notes) } : {});
const push = (user, changes) => post(user, { cursor: 0, changes });
const usedBytes = async () => (await raw("syncCounters").findOne({})).bytes;
/** Leaves this much room in the account's storage. The account must have pushed something. */
const leaveRoom = (room) =>
	raw("syncCounters").updateOne({}, { $set: { bytes: MAX_SYNC_BYTES - room } });

describe("#134: the storage limit of synced data", () => {
	it("counts each record once, at its present size in UTF-8 bytes", async () => {
		const user = await registerUser();
		const long = entry(0, { notes: 500 });
		const other = entry(1);
		await push(user, [long, other]);
		expect(await usedBytes()).toBe(sizeOf(long) + sizeOf(other));
		// The same request again changes nothing
		await push(user, [long, other]);
		expect(await usedBytes()).toBe(sizeOf(long) + sizeOf(other));

		const short = entry(0, { ms: 1 });
		await push(user, [short]);
		expect(await usedBytes()).toBe(sizeOf(short) + sizeOf(other));
		await push(user, [tombstone("entry", short.id, stampAt(T + 2))]);
		expect(await usedBytes()).toBe(RECORD_OVERHEAD_BYTES + sizeOf(other));
	});

	it("names the changes that don't fit, stores nothing, and takes the others when they are sent again", async () => {
		const user = await registerUser();
		await push(user, [entry(0)]);
		const [small, big, last] = [entry(1), entry(2, { notes: 900 }), entry(3)];
		await leaveRoom(sizeOf(small) + sizeOf(last));

		const res = await push(user, [small, big, last]);
		expect(res.status).toBe(400);
		expect(res.body.error).toEqual({
			code: "bad_request",
			message: "Your account's storage is full",
			fields: ["changes.1"],
		});
		expect(await raw("entries").countDocuments()).toBe(1);

		const again = await push(user, [small, last]);
		expect(again.status).toBe(200);
		expect(again.body.accepted).toEqual([small, last].map(refOf));
		expect(await usedBytes()).toBe(MAX_SYNC_BYTES);
	});

	it("a full account can still shorten and delete, which makes room; it can't grow a record", async () => {
		const user = await registerUser();
		const kept = entry(0, { notes: 100 });
		await push(user, [kept]);
		await leaveRoom(0);

		expect((await push(user, [entry(0, { notes: 101, ms: 1 })])).status).toBe(400);
		expect((await push(user, [entry(1)])).status).toBe(400);
		expect((await push(user, [entry(0, { notes: 99, ms: 2 })])).body.accepted).toHaveLength(1);
		expect(await usedBytes()).toBe(MAX_SYNC_BYTES - 2);
		expect(
			(await push(user, [tombstone("entry", kept.id, stampAt(T + 3))])).body.accepted
		).toHaveLength(1);
		expect(await usedBytes()).toBeLessThan(MAX_SYNC_BYTES - 2);
	});

	it("room that a deletion frees is there for a change before it in the same request", async () => {
		const user = await registerUser();
		const old = entry(5, { notes: 500 });
		await push(user, [old]);
		await leaveRoom(0);
		const changes = [entry(1), tombstone("entry", old.id, stampAt(T + 1))];
		const res = await push(user, changes);
		expect(res.status).toBe(200);
		expect(res.body.accepted).toHaveLength(2);
	});

	it("a full account ignores the deletion of a record it never stored, so the client is done with it", async () => {
		const user = await registerUser();
		await push(user, [entry(0)]);
		await leaveRoom(200);
		const refused = entry(1);
		expect((await push(user, [refused])).status).toBe(400);
		const deletion = tombstone("entry", refused.id, stampAt(T + 1));
		const res = await push(user, [deletion]);
		expect(res.status).toBe(200);
		expect(res.body.ignored).toEqual([refOf(deletion)]);
		expect(await raw("entries").countDocuments()).toBe(1);
	});

	it("counts the memory of clamped stamps, of changes that lose too, and refuses it when full", async () => {
		const user = await registerUser();
		const { id } = entry(0);
		const ahead = (n) =>
			tombstone("entry", id, stampAt(Date.now() + 3_600_000 - n, 0, `00000000000000${10 + n}`));
		await push(user, [ahead(0)]);
		const one = await usedBytes();
		expect(one).toBeGreaterThan(RECORD_OVERHEAD_BYTES);
		await push(user, [ahead(1), ahead(2), ahead(3)]);
		const [record] = await raw("entries").find({}).toArray();
		expect(Object.keys(record.clamped)).toHaveLength(4);
		expect(await usedBytes()).toBe(
			RECORD_OVERHEAD_BYTES + Buffer.byteLength(JSON.stringify(record.clamped))
		);
		await leaveRoom(0);
		expect((await push(user, [ahead(4)])).body.error.fields).toEqual(["changes.0"]);
	});

	it("an account over the limit (one that was lowered, say) can still shorten a record", async () => {
		const user = await registerUser();
		await push(user, [entry(0, { notes: 100 })]);
		await leaveRoom(-1000);
		expect((await push(user, [entry(0, { notes: 99, ms: 1 })])).body.accepted).toHaveLength(1);
		expect(await usedBytes()).toBe(MAX_SYNC_BYTES + 998);
	});

	it("names at most 20 changes, and a client that leaves the named ones out gets to the end", async () => {
		const user = await registerUser();
		await push(user, [entry(0)]);
		await leaveRoom(0);
		let changes = Array.from({ length: SYNC_LIMITS.pushMaxChanges }, (_, i) => entry(i + 1));
		const refusals = [];
		while (changes.length > 0) {
			const { status, body } = await push(user, changes);
			expect(status).toBe(400);
			refusals.push(body.error.fields.length);
			changes = changes.filter((_, i) => !body.error.fields.includes(`changes.${i}`));
		}
		expect(refusals).toEqual([20, 20, 20, 20, 20]);
	});

	it("is counted per account", async () => {
		const [full, other] = [await registerUser(), await registerUser()];
		await push(full, [entry(0)]);
		await leaveRoom(0);
		expect((await push(other, [entry(0)])).status).toBe(200);
	});
});

/** As the owner of the app does it (docs/RUNBOOK.md). */
const setTier = (user, tier) => raw("user").updateOne({ email: user.email }, { $set: { tier } });

describe("ADR 0038: the unlimited tier", () => {
	it("stores more than the standard limit, and is held to it again without the tier", async () => {
		const user = await registerUser();
		await push(user, [entry(0)]);
		await leaveRoom(0);
		expect((await push(user, [entry(1)])).status).toBe(400);
		await setTier(user, "unlimited");
		expect((await push(user, [entry(1)])).status).toBe(200);
		expect(await usedBytes()).toBeGreaterThan(MAX_SYNC_BYTES);
		await setTier(user, "standard");
		expect((await push(user, [entry(2)])).status).toBe(400);
		// What it has stays, and can be deleted
		expect(await raw("entries").countDocuments()).toBe(2);
		expect((await push(user, [tombstone("entry", entry(1).id, stampAt(T + 2))])).status).toBe(200);
	});

	it("is for a known name only", () => {
		expect(limitsOf("unlimited").maxPublished).toBe(Infinity);
		for (const tier of [undefined, null, "", "Unlimited", "toString", "__proto__", 1, {}])
			expect(limitsOf(tier)).toBe(TIERS.standard);
	});

	it("can't be asked for at sign-up, and the session doesn't tell it", async () => {
		const user = await registerUser({ tier: "unlimited" });
		expect((await raw("user").findOne({ email: user.email })).tier).toBeUndefined();
		await setTier(user, "unlimited");
		const res = await authed("get", "/api/auth/get-session", user.token);
		expect(res.body.user.email).toBe(user.email);
		expect(JSON.stringify(res.body)).not.toContain("unlimited");
	});
});

describe("#134: the limits on publishing", () => {
	const publish = (user) => authed("post", LIBRARY, user.token).send(publishBody());
	/** Copies this account published this many hours ago. */
	const addPublished = async (user, count, hoursAgo) => {
		const { _id: authorId } = await raw("user").findOne({ email: user.email });
		await raw("publicProtocols").insertMany(
			Array.from({ length: count }, () => ({
				id: randomUUID(),
				authorId,
				author: "Ann",
				name: "Protocol",
				description: "",
				targets: [targetData(randomUUID())],
				sources: [],
				allowRepublish: true,
				publishedAt: new Date(Date.now() - hoursAgo * 3_600_000),
			}))
		);
	};

	/** This account made its last changes to the library this many hours ago. */
	const setChanges = async (user, count, hoursAgo) => {
		const { _id: userId } = await raw("user").findOne({ email: user.email });
		const changes = Array.from(
			{ length: count },
			() => new Date(Date.now() - hoursAgo * 3_600_000)
		);
		await raw("publishCounters").updateOne({ userId }, { $set: { changes } }, { upsert: true });
	};

	it("#481: answers 429 beyond the daily limit, also for updates, and only the last 24 hours count", async () => {
		const user = await registerUser();
		const send = (name) =>
			authed("post", LIBRARY, user.token).send({
				...publishBody(protocolData({ name })),
				protocolId: "standard",
			});
		await setChanges(user, MAX_PUBLISHED_PER_DAY, 25);
		expect((await send("First")).status).toBe(201);
		await setChanges(user, MAX_PUBLISHED_PER_DAY - 1, 23);
		expect((await send("Second")).status).toBe(201);
		const res = await send("Third");
		expect(res.status).toBe(429);
		expect(res.body.error.code).toBe("too_many_requests");
		expect((await api().get(LIBRARY)).body.map(({ name }) => name)).toEqual(["Second"]);
	});

	it("#481: unpublishing makes room, but gives nothing back of the daily limit", async () => {
		const user = await registerUser();
		await addPublished(user, MAX_PUBLISHED, 48);
		await setChanges(user, MAX_PUBLISHED_PER_DAY - 1, 1);
		expect((await publish(user)).status).toBe(403);
		const unpublish = async () => {
			const { id } = await raw("publicProtocols").findOne({});
			expect((await authed("delete", `${LIBRARY}/${id}`, user.token)).status).toBe(204);
		};
		await unpublish();
		expect((await publish(user)).status).toBe(201);
		await unpublish();
		expect((await publish(user)).status).toBe(429);
	});

	it("answers 403 beyond the total, and another account can still publish", async () => {
		const [user, other] = [await registerUser(), await registerUser()];
		await addPublished(user, MAX_PUBLISHED - 1, 48);
		expect((await publish(user)).status).toBe(201);
		const res = await publish(user);
		expect(res.status).toBe(403);
		expect(res.body.error.message).toContain(String(MAX_PUBLISHED));
		expect((await publish(other)).status).toBe(201);
	});

	it("ADR 0038: don't hold for the unlimited tier", async () => {
		const user = await registerUser();
		await addPublished(user, MAX_PUBLISHED, 1);
		await setChanges(user, MAX_PUBLISHED_PER_DAY, 1);
		await setTier(user, "unlimited");
		expect((await publish(user)).status).toBe(201);
	});

	it("lets only one of several requests at once take the last place", async () => {
		const user = await registerUser();
		await addPublished(user, MAX_PUBLISHED - 1, 1);
		const answers = await Promise.all([publish(user), publish(user), publish(user)]);
		expect(answers.map((res) => res.status).sort()).toEqual([201, 403, 403]);
	});
});

describe("#134: the limit on requests", () => {
	it("answers 429 beyond the limit, per account, and leaves public endpoints alone", async () => {
		const [user, other] = [await registerUser(), await registerUser()];
		const app = createApp({ logger: createLogger({ level: "silent" }), maxRequestsPerMinute: 2 });
		// As authed() does, to this app
		const send = ({ token, id }) =>
			request(app)
				.post("/api/sync")
				.set({ Origin: ORIGIN, Cookie: token, [ACCOUNT_HEADER]: id })
				.send({ cursor: 0, changes: [] });
		expect((await send(user)).status).toBe(200);
		expect((await send(user)).status).toBe(200);
		const res = await send(user);
		expect(res.status).toBe(429);
		expect(res.body.error.code).toBe("too_many_requests");
		expect((await send(other)).status).toBe(200);
		expect((await request(app).get(LIBRARY)).status).toBe(200);
	});

	it("counts requests without a session per address, but never the health check", async () => {
		const app = createApp({
			logger: createLogger({ level: "silent" }),
			maxAnonymousRequestsPerMinute: 2,
		});
		const get = (path, ip) => request(app).get(path).set("X-Forwarded-For", ip);
		const statuses = [];
		for (const ip of [
			"2001:db8:1:2::1",
			"2001:db8:1:2:3::9",
			"2001:0db8:1:2:ffff::",
			"2001:db8:1:3::1",
		])
			statuses.push((await get(LIBRARY, ip)).status);
		expect(statuses).toEqual([200, 200, 429, 200]);
		for (let i = 0; i < 4; i++)
			expect((await get("/api/health", "2001:db8:1:2::1")).status).toBe(200);
	});

	it.each([
		["192.0.2.1", "192.0.2.1"],
		["::ffff:192.0.2.1", "::ffff:192.0.2.1"],
		["2001:db8::1", "2001:db8:0:0"],
		["::1", "0:0:0:0"],
		["2001:0DB8:1:2:3:4:5:6", "2001:db8:1:2"],
		[undefined, ""],
	])("the address %s counts as %s", (ip, network) => expect(networkOf(ip)).toBe(network));

	it("starts again after a minute, and when the clock was set back", () => {
		const now = vi.spyOn(Date, "now");
		try {
			now.mockReturnValue(1_000_000);
			const limit = createRateLimiter(1);
			limit("a");
			now.mockReturnValue(1_059_999);
			expect(() => limit("a")).toThrow("Too many requests");
			now.mockReturnValue(1_060_000);
			expect(() => limit("a")).not.toThrow();
			expect(() => limit("a")).toThrow("Too many requests");
			now.mockReturnValue(500_000);
			expect(() => limit("a")).not.toThrow();
		} finally {
			now.mockRestore();
		}
	});
});
