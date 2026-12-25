// #479 (ADR 0041): the owner's switches for publishing and sign-ups, the document `current` in `switches`.
import { ACCOUNT_HEADER } from "@app/shared";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import { createLogger } from "../../server/logger.ts";
import { SWITCHES_CACHE_MS, forgetSwitches } from "../../server/switches.ts";

import { ORIGIN, api, authed, mongoose, registerUser, uniqueIp, useDatabase } from "./helpers.js";
import { LIBRARY, post, publishBody } from "./sync-helpers.js";

useDatabase();
afterEach(() => vi.restoreAllMocks());

const switches = () => mongoose.connection.db.collection("switches");
/** As the owner does it, and after the server has forgotten what it knew. */
const setSwitches = async (values) => {
	await switches().replaceOne({ _id: "current" }, values, { upsert: true });
	forgetSwitches();
};
const publish = (user) => authed("post", LIBRARY, user.token).send(publishBody());
/** From now on, looks at the switches in the database go through `look`. */
const intercept = (look) => {
	const collection = mongoose.connection.collection.bind(mongoose.connection);
	vi.spyOn(mongoose.connection, "collection").mockImplementation((name, ...rest) =>
		name === "switches" ? { findOne: look } : collection(name, ...rest)
	);
};
const newUser = () => ({
	name: "New",
	email: `new-${Math.random().toString(36).slice(2)}@example.test`,
	password: "a-long-password-1",
});
const signUp = (agent = api()) =>
	agent.post("/api/auth/sign-up/email").set("X-Forwarded-For", uniqueIp()).send(newUser());
const paused = (what) => ({
	error: {
		code: "unavailable",
		message: `${what} is paused at the moment. Please try again later.`,
	},
});

describe("#479: the switches", () => {
	it("are on without a document, and the server makes one to edit", async () => {
		expect((await signUp()).status).toBe(200);
		expect(await switches().find().toArray()).toEqual([
			{ _id: "current", publishing: true, signUp: true },
		]);
		expect((await publish(await registerUser())).status).toBe(201);
	});

	it("publishing off: 503, nothing is stored, and the rest works", async () => {
		const user = await registerUser();
		await publish(user);
		await setSwitches({ publishing: false, signUp: true });
		const res = await publish(user);
		expect(res.status).toBe(503);
		expect(res.body).toEqual(paused("Publishing"));
		expect((await api().get(LIBRARY)).body).toHaveLength(1);
		expect((await signUp()).status).toBe(200);
		expect((await post(user, { cursor: 0, changes: [] })).status).toBe(200);
	});

	it("P-36: publishing off: what is published can still be unpublished", async () => {
		const user = await registerUser();
		const { body } = await publish(user);
		await setSwitches({ publishing: false, signUp: true });
		expect((await authed("delete", `${LIBRARY}/${body.id}`, user.token)).status).toBe(204);
		expect((await api().get(LIBRARY)).body).toEqual([]);
	});

	it("sign-up off: 503, no account is made, and existing ones work", async () => {
		const user = await registerUser();
		await setSwitches({ publishing: true, signUp: false });
		const res = await signUp();
		expect(res.status).toBe(503);
		expect(res.body).toEqual(paused("Signing up"));
		expect(res.headers["set-cookie"]).toBeUndefined();
		expect(await mongoose.connection.db.collection("user").countDocuments()).toBe(1);
		const signIn = await api()
			.post("/api/auth/sign-in/email")
			.set("X-Forwarded-For", uniqueIp())
			.send({ email: user.email, password: user.password });
		expect(signIn.status).toBe(200);
		expect((await publish(user)).status).toBe(201);
	});

	it("a missing field is on, and any value but true is off", async () => {
		const user = await registerUser();
		await setSwitches({ signUp: false });
		expect((await publish(user)).status).toBe(201);
		for (const value of ["true", "false", 1, 0, null, {}]) {
			await setSwitches({ publishing: value });
			expect((await publish(user)).status, JSON.stringify(value)).toBe(503);
		}
	});

	it("are read again after half a minute, and not before", async () => {
		const user = await registerUser();
		await switches().updateOne({ _id: "current" }, { $set: { publishing: false } });
		expect((await publish(user)).status).toBe(201);
		const now = performance.now();
		vi.spyOn(performance, "now").mockImplementation(() => now + SWITCHES_CACHE_MS + 1);
		expect((await publish(user)).status).toBe(503);
	});

	it.each([
		["fail", () => Promise.reject(new Error("no answer"))],
		["hang", () => new Promise(() => undefined)],
	])("keep their last values while looks at them %s", async (_how, answer) => {
		const user = await registerUser();
		await setSwitches({ publishing: false });
		expect((await publish(user)).status).toBe(503);
		const now = performance.now();
		vi.spyOn(performance, "now").mockImplementation(() => now + SWITCHES_CACHE_MS + 1);
		const look = vi.fn(answer);
		intercept(look);
		expect((await publish(user)).body).toEqual(paused("Publishing"));
		// The next request looks again, and doesn't wait for the last look
		expect((await publish(user)).body).toEqual(paused("Publishing"));
		expect(look).toHaveBeenCalledTimes(2);
	});

	it.each([
		["publishing", LIBRARY, publishBody, "publicProtocols", 0],
		["a sign-up", "/api/auth/sign-up/email", newUser, "user", 1],
	])(
		"#423: %s has no effect after its 503 for taking too long",
		async (_what, path, body, name, count) => {
			const user = await registerUser();
			forgetSwitches();
			let answered;
			const done = new Promise((resolve) => (answered = resolve));
			intercept(async () => {
				await new Promise((resolve) => setTimeout(resolve, 600)); // less than SWITCHES_TIMEOUT_MS
				setTimeout(answered, 500); // longer than the work takes
				return { _id: "current", publishing: true, signUp: true };
			});
			const app = createApp({ logger: createLogger({ level: "silent" }), answerTimeoutMs: 300 });
			const res = await request(app)
				.post(path)
				.set({ Origin: ORIGIN, Cookie: user.token, [ACCOUNT_HEADER]: user.id })
				.set("X-Forwarded-For", uniqueIp())
				.send(body());
			expect(res.status).toBe(503);
			await done;
			expect(await mongoose.connection.db.collection(name).countDocuments()).toBe(count);
		}
	);

	it("log a change and an unknown field once, and a paused request raises no alert", async () => {
		const lines = [];
		const logger = createLogger({
			level: "info",
			stream: { write: (line) => void lines.push(JSON.parse(line)) },
		});
		const app = request(createApp({ logger }));
		const send = () => signUp({ post: (path) => app.post(path).set("Origin", ORIGIN) });
		await setSwitches({ signUp: false, signups: false });
		expect((await send()).status).toBe(503);
		expect((await send()).status).toBe(503);
		const text = lines.map((line) => JSON.stringify(line)).join("\n");
		expect(text.match(/The switches have changed/g)).toHaveLength(1);
		expect(text.match(/fields that do nothing/g)).toHaveLength(1);
		expect(text).not.toMatch(/"severity":"ERROR"|"level":50/);
		expect(text).toContain("/api/auth/sign-up/email");
	});
});
