// The public protocol library (M4 step 9, #95): GET /api/library and POST /api/library, on the `publicProtocols`
// collection. The old /api/programs/public and /api/program/publish (named before #159) were retired in step 11 (#97).
import * as shared from "@app/shared";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import PublicProtocol from "../../server/models/public-protocol.ts";

import { api, authGuardTests, authed, mongoose, registerUser, useDatabase } from "./helpers.js";
import {
	LIBRARY,
	largestProtocol,
	protocolData,
	publishBody,
	sourceData,
	targetData,
} from "./sync-helpers.js";

useDatabase();

const published = () => mongoose.connection.db.collection("publicProtocols");
const publish = (user, body) => authed("post", LIBRARY, user.token).send(body);

describe("GET /api/library", () => {
	it("P-11: 200 [] when nothing is published, without a session", async () => {
		const res = await api().get(LIBRARY);
		expect(res.status).toBe(200);
		expect(res.body).toEqual([]);
	});

	it("P-11: ignores the session: a forged cookie or a valid one gets the same answer", async () => {
		const user = await registerUser();
		await publish(user, publishBody());
		const anonymous = await api().get(LIBRARY);
		const forged = await api().get(LIBRARY).set("Cookie", "better-auth.session_token=forged.value");
		const signedIn = await authed("get", LIBRARY, user.token);
		expect(forged.status).toBe(200);
		expect(signedIn.status).toBe(200);
		expect(forged.body).toEqual(anonymous.body);
		expect(signedIn.body).toEqual(anonymous.body);
		expect(anonymous.body).toHaveLength(1);
	});

	it("ADR 0031: may be kept for a minute, and answers 304 after that when nothing changed", async () => {
		const res = await api().get(LIBRARY);
		expect(res.headers["cache-control"]).toBe("public, max-age=60");
		const same = await api().get(LIBRARY).set("If-None-Match", res.headers.etag);
		expect(same.status).toBe(304);
		expect(same.headers["cache-control"]).toBe("public, max-age=60");
		await publish(await registerUser(), publishBody());
		const changed = await api().get(LIBRARY).set("If-None-Match", res.headers.etag);
		expect(changed.status).toBe(200);
		expect(changed.body).toHaveLength(1);
	});

	it("ADR 0031: a refused request isn't kept", async () => {
		const res = await api().get(`${LIBRARY}?limit=0`);
		expect(res.status).toBe(400);
		expect(res.headers["cache-control"]).toBe("no-store");
	});

	it("P-9: the 20 newest, newest first, with no authorId or _id in the answer", async () => {
		const authorId = new mongoose.Types.ObjectId();
		const base = Date.now();
		// 25 published protocols with distinct, known dates (inserted directly so the order doesn't depend on timing).
		const docs = Array.from({ length: 25 }, (_, i) => ({
			id: randomUUID(),
			authorId,
			author: "Ann",
			name: `Protocol ${i}`,
			description: `Description ${i}`,
			targets: [targetData(randomUUID())],
			sources: [sourceData()],
			allowRepublish: i % 2 === 0,
			publishedAt: new Date(base + i * 1000),
		}));
		await published().insertMany([...docs].reverse());

		const res = await api().get(LIBRARY);
		expect(res.status).toBe(200);
		expect(res.body).toHaveLength(20);
		expect(res.body.map((p) => p.name)).toEqual(
			Array.from({ length: 20 }, (_, i) => `Protocol ${24 - i}`)
		);
		for (const protocol of res.body) {
			expect(Object.keys(protocol).sort()).toEqual([
				"allowRepublish",
				"author",
				"description",
				"id",
				"name",
				"publishedAt",
				"sources",
				"targets",
			]);
		}
		expect(res.body[0].publishedAt).toBe(new Date(base + 24_000).toISOString());
		expect(res.body[0].id).toBe(docs[24].id);
		expect(res.body[0].targets).toEqual(docs[24].targets);
		expect(res.body[0].sources).toEqual(docs[24].sources);
		expect(res.body[0].allowRepublish).toBe(docs[24].allowRepublish);
		expect(JSON.stringify(res.body)).not.toContain(authorId.toString());
	});

	describe("the next pages", () => {
		const doc = (name, publishedAt) => ({
			id: randomUUID(),
			authorId: new mongoose.Types.ObjectId(),
			author: "Ann",
			name,
			description: "",
			targets: [targetData(randomUUID())],
			sources: [],
			allowRepublish: true,
			publishedAt,
		});
		const list = async (query) => (await api().get(LIBRARY).query(query).expect(200)).body;
		const after = ({ publishedAt, id }) => ({ before: publishedAt, beforeId: id });

		it("P-9: go on after the last protocol, also between those of the same moment", async () => {
			const now = new Date();
			const same = Array.from({ length: 6 }, (_, i) => doc(`Same ${i}`, now));
			const older = doc("Older", new Date(now - 1));
			await published().insertMany([older, ...same]);

			const pages = [await list({ limit: 3 })];
			while (pages.at(-1).length)
				pages.push(await list({ limit: 3, ...after(pages.at(-1).at(-1)) }));
			expect(pages.map((page) => page.length)).toEqual([3, 3, 1, 0]);
			const names = pages.flat().map(({ name }) => name);
			expect(names.at(-1)).toBe("Older");
			expect(new Set(names).size).toBe(7);
		});

		it("P-9: don't change when another protocol is published, or the last one is gone", async () => {
			const now = Date.now();
			const docs = [1, 2, 3, 4].map((i) => doc(`P${i}`, new Date(now - i * 1000)));
			await published().insertMany(docs);
			const [, last] = await list({ limit: 2 });
			await published().insertOne(doc("Newest", new Date(now)));
			await published().deleteOne({ id: last.id });
			expect((await list({ limit: 2, ...after(last) })).map(({ name }) => name)).toEqual([
				"P3",
				"P4",
			]);
		});

		it.each([
			[{ limit: 0 }, "query.limit"],
			[{ limit: 22 }, "query.limit"],
			[{ limit: "all" }, "query.limit"],
			[{ before: "yesterday", beforeId: randomUUID() }, "query.before"],
			[{ before: "2026-12-01T00:00:00.000Z" }, "query.beforeId"],
			[{ beforeId: randomUUID() }, "query.beforeId"],
			[{ before: { $gt: "" }, beforeId: randomUUID() }, "query.beforeId"],
		])("P-9: 400 for %j", async (query, field) => {
			const res = await api().get(LIBRARY).query(query);
			expect(res.status).toBe(400);
			expect(res.body.error.fields).toEqual([field]);
		});
	});

	it("#423: a page of very large protocols holds fewer, and the pages together still hold all", async () => {
		const authorId = new mongoose.Types.ObjectId();
		const description = "x".repeat(1000);
		const targets = Array.from({ length: 30 }, () => ({
			...targetData(randomUUID()),
			description,
		}));
		const large = Array.from({ length: 21 }, (_, i) => ({
			id: randomUUID(),
			authorId,
			author: "Ann",
			name: `Large ${i}`,
			description: "",
			targets,
			sources: [],
			allowRepublish: true,
			publishedAt: new Date(Date.now() - i * 1000),
		}));
		await published().insertMany(large);
		const close = vi.spyOn(mongoose.mongo.FindCursor.prototype, "close");
		const pages = [(await api().get(LIBRARY).query({ limit: 21 })).body];
		while (shared.isFullLibraryPage(pages.at(-1))) {
			const { publishedAt, id } = pages.at(-1).at(-1);
			const query = { limit: 21, before: publishedAt, beforeId: id };
			pages.push((await api().get(LIBRARY).query(query)).body);
		}
		expect(close.mock.calls.length).toBeGreaterThanOrEqual(pages.length);
		close.mockRestore();
		expect(pages[0].length).toBeLessThan(10);
		expect(JSON.stringify(pages[0]).length).toBeLessThan(400_000);
		expect(pages.flat().map(({ name }) => name)).toEqual(large.map(({ name }) => name));
	});

	it("#423: the first page is read once for many readers, and again after a deleted account", async () => {
		const user = await registerUser();
		await publish(user, publishBody());
		const find = vi.spyOn(PublicProtocol, "find");
		const answers = await Promise.all(Array.from({ length: 5 }, () => api().get(LIBRARY)));
		expect(answers.map(({ body }) => body.length)).toEqual([1, 1, 1, 1, 1]);
		expect(find).toHaveBeenCalledTimes(1);
		find.mockRestore();
		await authed("post", "/api/auth/delete-user", user.token).send({ password: user.password });
		expect((await api().get(LIBRARY)).body).toEqual([]);
	});

	it("matches the contract's PublicProtocol list", async () => {
		const user = await registerUser();
		await publish(user, publishBody());
		const res = await api().get(LIBRARY);
		expect(shared.endpoints.listLibrary.response.body.safeParse(res.body).success).toBe(true);
	});

	it("the old /api/programs/public endpoint is gone: a JSON 404", async () => {
		const res = await api().get("/api/programs/public");
		expect(res.status).toBe(404);
		expect(res.body).toEqual({ error: { code: "not_found", message: "Not found" } });
	});
});

describe("GET /api/library/summaries and /:id", () => {
	const SUMMARIES = `${LIBRARY}/summaries`;

	it("P-9: lists what a card shows, newest first, and nothing else", async () => {
		const user = await registerUser({ name: "Ann" });
		const targets = [targetData(randomUUID()), targetData(randomUUID(), { hidden: true })];
		await publish(user, publishBody(protocolData({ name: "Old", targets })));
		const { body: newest } = await publish(user, publishBody(protocolData({ name: "New" })));
		const res = await api().get(SUMMARIES);
		expect(res.status).toBe(200);
		expect(res.headers["cache-control"]).toBe("public, max-age=60");
		expect(res.body.map(({ name }) => name)).toEqual(["New", "Old"]);
		expect(res.body[0].id).toBe(newest.id);
		const { name, icon } = targets[0];
		expect(res.body[1]).toEqual({
			id: expect.any(String),
			name: "Old",
			author: "Ann",
			publishedAt: expect.any(String),
			targets: [{ name, icon }],
		});
	});

	it("P-9: goes on after the last protocol, and refuses half a position", async () => {
		const user = await registerUser();
		for (const name of ["C", "B", "A"]) await publish(user, publishBody(protocolData({ name })));
		const { body: first } = await api().get(SUMMARIES).query({ limit: 2 });
		const { publishedAt: before, id: beforeId } = first.at(-1);
		const { body: rest } = await api().get(SUMMARIES).query({ limit: 2, before, beforeId });
		expect([...first, ...rest].map(({ name }) => name)).toEqual(["A", "B", "C"]);
		expect((await api().get(SUMMARIES).query({ before })).status).toBe(400);
	});

	it("#481: the first page is read once for many readers, and again after a publication", async () => {
		const user = await registerUser();
		await publish(user, publishBody());
		const find = vi.spyOn(PublicProtocol, "find");
		await Promise.all(Array.from({ length: 5 }, () => api().get(SUMMARIES)));
		expect(find).toHaveBeenCalledTimes(1);
		find.mockRestore();
		await publish(user, publishBody());
		expect((await api().get(SUMMARIES)).body).toHaveLength(2);
	});

	it("P-12: answers one protocol whole, without its author's id, and it may be kept for a minute", async () => {
		const user = await registerUser();
		const { body } = await publish(user, publishBody());
		const res = await api().get(`${LIBRARY}/${body.id}`);
		expect(res.status).toBe(200);
		expect(res.headers["cache-control"]).toBe("public, max-age=60");
		expect(res.body).toEqual((await api().get(LIBRARY)).body[0]);
		expect(JSON.stringify(res.body)).not.toContain(user.id);
	});

	it("P-12: 404 for one that isn't there, which isn't kept, and 400 for what isn't an id", async () => {
		const gone = await api().get(`${LIBRARY}/${randomUUID()}`);
		expect(gone.status).toBe(404);
		expect(gone.body.error.message).toMatch(/changed or removed/);
		expect(gone.headers["cache-control"]).toBe("no-store");
		expect((await api().get(`${LIBRARY}/standard`)).status).toBe(400);
	});
});

describe("POST /api/library", () => {
	authGuardTests("post", LIBRARY);

	it("403 without an Origin or from another origin, before the session is looked at", async () => {
		const user = await registerUser();
		const none = await authed("post", LIBRARY, user.token).unset("Origin").send(publishBody());
		const evil = await authed("post", LIBRARY, user.token)
			.set("Origin", "https://evil.example")
			.send(publishBody());
		const anonymous = await api()
			.post(LIBRARY)
			.set("Origin", "https://evil.example")
			.send(publishBody());
		for (const res of [none, evil, anonymous]) {
			expect(res.status).toBe(403);
			expect(res.body).toEqual({
				error: { code: "forbidden", message: "Cross-origin request refused" },
			});
		}
		expect(await published().countDocuments()).toBe(0);
	});

	it("P-31: 201 { id }: a new UUID that is none of the ids in the protocol sent; target ids are kept", async () => {
		const user = await registerUser();
		const targetId = randomUUID();
		const protocol = protocolData({
			name: "Push",
			description: "Upper body",
			targets: [targetData(targetId), targetData("standard-arms")],
		});
		const before = Date.now();
		const res = await publish(user, publishBody(protocol));
		const after = Date.now();
		expect(res.status).toBe(201);
		expect(Object.keys(res.body)).toEqual(["id"]);
		expect(shared.Uuid.safeParse(res.body.id).success).toBe(true);
		expect(protocol.targets.map((f) => f.id)).not.toContain(res.body.id);

		const list = (await api().get(LIBRARY)).body;
		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({
			id: res.body.id,
			name: "Push",
			description: "Upper body",
			author: user.name,
		});
		// The published copy keeps the target ids and everything in them.
		expect(list[0].targets).toEqual(protocol.targets);
		expect(list[0].targets[0].id).toBe(targetId);
		const publishedAt = new Date(list[0].publishedAt).getTime();
		expect(publishedAt).toBeGreaterThanOrEqual(before);
		expect(publishedAt).toBeLessThanOrEqual(after);
	});

	it("#423: 400 for a name that nobody can see or that turns the text around", async () => {
		const user = await registerUser();
		for (const name of ["\u200b", "\u2800", "Strength\u202e"]) {
			const res = await publish(user, publishBody({ ...protocolData(), name }));
			expect(res.status).toBe(400);
			expect(res.body.error.message).toMatch(/visible characters/);
		}
		expect((await api().get(LIBRARY)).body).toEqual([]);
	});

	it("P-31: stores the session user as author (name, and the id as an ObjectId), whatever the body says", async () => {
		const user = await registerUser({ name: "Ann Author" });
		const res = await publish(user, { ...publishBody(), author: "Mallory", authorId: "x" });
		// Unknown keys are rejected rather than ignored (the body is strict), so nothing sent can pick the author.
		expect(res.status).toBe(400);
		const inside = await publish(user, publishBody({ ...protocolData(), author: "Mallory" }));
		expect(inside.status).toBe(400);

		const ok = await publish(user, publishBody());
		expect(ok.status).toBe(201);
		const stored = await published().findOne({ id: ok.body.id });
		expect(stored.author).toBe("Ann Author");
		expect(stored.authorId).toBeInstanceOf(mongoose.Types.ObjectId);
		expect(stored.authorId.toString()).toBe(user.id);
		expect(stored.publishedAt).toBeInstanceOf(Date);
		expect((await api().get(LIBRARY)).body[0].author).toBe("Ann Author");
	});

	it("P-31: from an app that hasn't updated, each publish makes a new copy with a new id, even for the same protocol", async () => {
		const user = await registerUser();
		const body = publishBody();
		const first = await publish(user, body);
		const second = await publish(user, body);
		expect(first.status).toBe(201);
		expect(second.status).toBe(201);
		expect(second.body.id).not.toBe(first.body.id);
		expect(await published().countDocuments()).toBe(2);
	});

	it.each([
		["an unknown key beside the protocol", (b) => (b.id = randomUUID())],
		["an unknown top-level key in the protocol", (b) => (b.protocol.id = randomUUID())],
		["an unknown key in a target", (b) => (b.protocol.targets[0].extra = 1)],
		[
			"a protocol sent bare, as before ADR 0032",
			(b) => Object.assign(b, b.protocol, { protocol: undefined }),
		],
		["no protocol", (b) => delete b.protocol],
		["no allowRepublish", (b) => delete b.allowRepublish],
		["allowRepublish as a string", (b) => (b.allowRepublish = "true")],
		["no name", (b) => delete b.protocol.name],
		["no targets", (b) => delete b.protocol.targets],
		["no sources", (b) => delete b.protocol.sources],
		["an empty name", (b) => (b.protocol.name = " ")],
		["a name over 100 characters", (b) => (b.protocol.name = "x".repeat(101))],
		["a control character in the name", (b) => (b.protocol.name = "Push\u0000")],
		["a lone surrogate in a description", (b) => (b.protocol.description = "\ud800")],
		["a target with no icon", (b) => delete b.protocol.targets[0].icon],
		[
			"a target with no level and no metric",
			(b) => Object.assign(b.protocol.targets[0], { levels: [], metrics: [] }),
		],
		[
			"more than 30 targets",
			(b) => (b.protocol.targets = Array.from({ length: 31 }, () => targetData())),
		],
		["a repeated target id", (b) => b.protocol.targets.push({ ...b.protocol.targets[0] })],
		[
			"more than 20 sources",
			(b) => (b.protocol.sources = Array.from({ length: 21 }, () => sourceData())),
		],
		["targets as a JSON string (the old format)", (b) => (b.protocol.targets = "[]")],
	])("400 bad_request with fields for %s, and nothing is published", async (_name, mutate) => {
		const user = await registerUser();
		const body = publishBody();
		mutate(body);
		const res = await publish(user, body);
		expect(res.status).toBe(400);
		expect(res.body.error.code).toBe("bad_request");
		expect(res.body.error.fields.length).toBeGreaterThan(0);
		expect(await published().countDocuments()).toBe(0);
	});

	it("P-31, P-22: publishes only the visible targets, in order, with no hidden key", async () => {
		const user = await registerUser();
		const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
		const protocol = protocolData({
			targets: [targetData(a), targetData(b, { hidden: true }), targetData(c)],
		});
		const res = await publish(user, publishBody(protocol));
		expect(res.status).toBe(201);

		const [listed] = (await api().get(LIBRARY)).body;
		expect(listed.targets.map((t) => t.id)).toEqual([a, c]);
		expect(JSON.stringify(listed)).not.toContain("hidden");
		const stored = await published().findOne({ id: res.body.id });
		expect(stored.targets.map((t) => t.id)).toEqual([a, c]);
		expect(JSON.stringify(stored.targets)).not.toContain("hidden");
		expect(shared.endpoints.listLibrary.response.body.safeParse([listed]).success).toBe(true);
	});

	it("P-31: 400 for a protocol whose targets are all hidden, naming the targets; nothing is published", async () => {
		const user = await registerUser();
		const res = await publish(
			user,
			publishBody(protocolData({ targets: [targetData(randomUUID(), { hidden: true })] }))
		);
		expect(res.status).toBe(400);
		expect(res.body.error.code).toBe("bad_request");
		expect(res.body.error.fields).toEqual(["protocol.targets"]);
		expect(await published().countDocuments()).toBe(0);
	});

	it("P-31: 400 for a protocol with no targets at all; nothing is published", async () => {
		const user = await registerUser();
		const res = await publish(user, publishBody(protocolData({ targets: [] })));
		expect(res.status).toBe(400);
		expect(res.body.error.fields).toEqual(["protocol.targets"]);
		expect(await published().countDocuments()).toBe(0);
	});

	it("P-32: 400 for a protocol with a source that disallows republishing, naming the sources; nothing is published", async () => {
		const user = await registerUser();
		const sources = [sourceData(), sourceData({ allowRepublish: false })];
		const res = await publish(user, publishBody(protocolData({ sources })));
		expect(res.status).toBe(400);
		expect(res.body.error.code).toBe("bad_request");
		expect(res.body.error.fields).toEqual(["protocol.sources"]);
		expect(await published().countDocuments()).toBe(0);
	});

	it("P-32: allowRepublish false is publishable when every source allows it", async () => {
		const user = await registerUser();
		const res = await publish(user, publishBody(protocolData({ sources: [sourceData()] }), false));
		expect(res.status).toBe(201);
		expect((await api().get(LIBRARY)).body[0]).toMatchObject({ allowRepublish: false });
	});

	it("P-14, P-32: sources and allowRepublish are stored and returned as sent, in order", async () => {
		const user = await registerUser();
		const sources = [
			sourceData({ name: "First", author: "Ann" }),
			sourceData({ name: "Second", author: "Bob" }),
		];
		const yes = await publish(user, publishBody(protocolData({ name: "Yes", sources }), true));
		const no = await publish(user, publishBody(protocolData({ name: "No", sources: [] }), false));
		expect(yes.status).toBe(201);
		expect(no.status).toBe(201);

		const list = (await api().get(LIBRARY)).body;
		const byName = Object.fromEntries(list.map((p) => [p.name, p]));
		expect(byName.Yes).toMatchObject({ sources, allowRepublish: true });
		expect(byName.No).toMatchObject({ sources: [], allowRepublish: false });
		expect(shared.endpoints.listLibrary.response.body.safeParse(list).success).toBe(true);
		const stored = await published().findOne({ id: yes.body.id });
		expect(stored.sources).toEqual(sources);
		expect(stored.allowRepublish).toBe(true);
	});

	it("the response matches the contract", async () => {
		const user = await registerUser();
		const res = await publish(user, publishBody());
		expect(res.status).toBe(shared.endpoints.publishToLibrary.response.status);
		expect(shared.endpoints.publishToLibrary.response.body.safeParse(res.body).success).toBe(true);
	});
});

describe("P-36: updating and unpublishing", () => {
	const P = randomUUID();
	const send = (user, changes, protocolId = P, allowRepublish = true) =>
		publish(user, { ...publishBody(protocolData(changes), allowRepublish), protocolId });
	const mine = async (user) => (await authed("get", `${LIBRARY}/mine`, user.token)).body;
	const remove = (user, id) => authed("delete", `${LIBRARY}/${id}`, user.token);

	authGuardTests("get", `${LIBRARY}/mine`);
	authGuardTests("delete", `${LIBRARY}/${P}`);

	it("P-36: publishing a protocol again updates its copy, which gets a new id and keeps its place", async () => {
		const user = await registerUser();
		const targets = [targetData(randomUUID())];
		const { body: first } = await send(user, { name: "One", targets });
		await send(user, { name: "Other", targets }, "standard");
		const [, before] = (await api().get(LIBRARY)).body;
		expect(before.updatedAt).toBeUndefined();

		const res = await send(user, { name: "Two", targets }, P, false);
		expect(res.status).toBe(201);
		expect(res.body.id).not.toBe(first.id);
		const list = (await api().get(LIBRARY)).body;
		expect(list.map(({ name }) => name)).toEqual(["Other", "Two"]);
		expect(list[1]).toEqual({
			...before,
			id: res.body.id,
			name: "Two",
			allowRepublish: false,
			updatedAt: expect.any(String),
		});
		expect((await api().get(`${LIBRARY}/${first.id}`)).status).toBe(404);
		const [, summary] = (await api().get(`${LIBRARY}/summaries`)).body;
		expect(summary).toMatchObject({ id: res.body.id, name: "Two", updatedAt: list[1].updatedAt });
	});

	it("P-36: the same protocol sent again, as after a lost answer, changes nothing and doesn't count", async () => {
		const user = await registerUser();
		const changes = {
			name: "One",
			targets: [targetData(randomUUID(), { hidden: true }), targetData()],
		};
		const { body: first } = await send(user, changes);
		const again = await send(user, changes);
		expect(again.status).toBe(201);
		expect(again.body).toEqual(first);
		const { published: own } = await mine(user);
		expect(own).toHaveLength(1);
		expect(own[0].updatedAt).toBeUndefined();
		const counter = await mongoose.connection.db.collection("publishCounters").findOne({});
		expect(counter.changes).toHaveLength(1);
	});

	it("P-36: two requests at the same moment make one copy", async () => {
		const user = await registerUser();
		const changes = { name: "One", targets: [targetData()] };
		const answers = await Promise.all([send(user, changes), send(user, changes)]);
		expect(answers.map(({ status }) => status)).toEqual([201, 201]);
		expect(await published().countDocuments()).toBe(1);
	});

	it("P-36: two accounts with the same protocol id, such as the starter's, have a copy each", async () => {
		const [ann, bob] = [await registerUser(), await registerUser()];
		await send(ann, { name: "Ann's" }, "standard");
		await send(bob, { name: "Bob's" }, "standard");
		expect((await mine(ann)).published.map(({ name }) => name)).toEqual(["Ann's"]);
		expect((await mine(bob)).published.map(({ name }) => name)).toEqual(["Bob's"]);
	});

	it("P-36: lists the account's own, with the protocol each came from, which nobody else gets", async () => {
		const user = await registerUser();
		await publish(user, publishBody(protocolData({ name: "From an old app" })));
		const { body } = await send(user, { name: "One" }, P, false);
		const { published: own, max } = await mine(user);
		expect(max).toBe(5);
		expect(own.map(({ name }) => name)).toEqual(["One", "From an old app"]);
		expect(own[0]).toMatchObject({ id: body.id, protocolId: P, allowRepublish: false });
		expect(own[1].protocolId).toBeUndefined();
		for (const path of ["", "/summaries", `/${body.id}`])
			expect(JSON.stringify((await api().get(LIBRARY + path)).body)).not.toContain(P);
		const res = await authed("get", `${LIBRARY}/mine`, user.token);
		expect(res.headers["cache-control"]).toBe("no-store");
	});

	it("P-36: unpublishing takes it out of the library at once, and only its author can", async () => {
		const [ann, bob] = [await registerUser(), await registerUser()];
		const { body } = await send(ann, {});
		expect((await api().get(LIBRARY)).body).toHaveLength(1);
		expect((await remove(bob, body.id)).status).toBe(404);
		expect((await mine(ann)).published).toHaveLength(1);
		expect((await remove(ann, body.id)).status).toBe(204);
		expect((await api().get(LIBRARY)).body).toEqual([]);
		expect((await remove(ann, body.id)).status).toBe(404);
	});
});

// Review of #127.
describe("POST /api/library: large protocols and empty descriptions", () => {
	it("P-31: publishes a protocol with an empty description", async () => {
		const user = await registerUser();
		const res = await authed("post", LIBRARY, user.token).send(
			publishBody(protocolData({ description: "" }))
		);
		expect(res.status).toBe(201);
		const [published] = (await api().get(LIBRARY)).body;
		expect(published).toMatchObject({ id: res.body.id, description: "" });
	});

	it("P-31: takes 40,000 characters without the hidden targets, in a body over the global 100 kB limit, and refuses one more", async () => {
		const user = await registerUser();
		const COUNT = 28;
		const ids = Array.from({ length: COUNT }, () => randomUUID());
		const withText = (perTarget, rest) =>
			protocolData({
				sources: largestProtocol().sources,
				description: "あ".repeat(rest),
				targets: [
					...largestProtocol().targets.slice(0, 2),
					...ids.map((id) => targetData(id, { description: "あ".repeat(perTarget) })),
				],
			});
		const sizeOf = (protocol) => JSON.stringify(shared.publishedPart(protocol)).length;
		const room = shared.MAX_PUBLISHED_CHARACTERS - sizeOf(withText(0, 0));
		const fits = publishBody(withText(Math.floor(room / COUNT), room % COUNT));
		expect(sizeOf(fits.protocol)).toBe(40_000);
		expect(Buffer.byteLength(JSON.stringify(fits))).toBeGreaterThan(100_000);
		expect((await publish(user, fits)).status).toBe(201);

		fits.protocol.name += "x";
		const res = await publish(user, fits);
		expect(res.status).toBe(400);
		expect(res.body.error.message).toMatch(/too large to publish/);
		expect(await published().countDocuments()).toBe(1);
	});

	it("413 for a library body over the 256 kB limit", async () => {
		const user = await registerUser();
		const res = await authed("post", LIBRARY, user.token).send(
			publishBody(protocolData({ description: "x".repeat(300_000) }))
		);
		expect(res.status).toBe(413);
		expect(res.body.error.code).toBe("payload_too_large");
		expect(await published().countDocuments()).toBe(0);
	});
});
