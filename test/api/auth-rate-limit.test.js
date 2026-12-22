// Better Auth's rate limits (M4 step 8, ADR 0024, #36): 429 after the limit, counters in MongoDB, and the client IP the
// limit is keyed on (read only from the header app.ts writes from req.ip, so a client can't pick it).
//
// Better Auth allows sign-up and sign-in 3 requests per 10 s per client IP. Every test uses client IPs of its own
// (X-Forwarded-For with the app's 1 trusted hop), and the rateLimit collection is emptied before each test.
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "../../server/app.ts";
import { CLIENT_IP_HEADER } from "../../server/auth.ts";

import { ORIGIN, api, authed, mongoose, registerUser, uniqueIp, useDatabase } from "./helpers.js";

useDatabase();

const SIGN_IN = "/api/auth/sign-in/email";
const SIGN_UP = "/api/auth/sign-up/email";
const TOO_MANY = { message: "Too many requests. Please try again later." };
const counters = () => mongoose.connection.db.collection("rateLimit").find({}).toArray();

/** Sends `n` sign-in attempts with a wrong password; `headers(i)` gives each attempt's extra headers. Returns the statuses. */
async function failedSignIns(email, n, headers, send = (body) => api().post(SIGN_IN).send(body)) {
	const statuses = [];
	for (let i = 0; i < n; i++) {
		let req = send({ email, password: "wrong-password" });
		for (const [name, value] of Object.entries(headers(i))) req = req.set(name, value);
		statuses.push((await req).status);
	}
	return statuses;
}

describe("sign-in", () => {
	// https://github.com/Sebsterio/protocool/issues/36
	it("#36: repeated failed sign-ins get 429 from the 4th within 10 s", async () => {
		const user = await registerUser();
		const ip = uniqueIp();
		const statuses = await failedSignIns(user.email, 12, () => ({ "X-Forwarded-For": ip }));
		expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
		expect(new Set(statuses.slice(3))).toEqual(new Set([429]));
	});

	it("429 { message } with an x-retry-after header, and no cookie", async () => {
		const user = await registerUser();
		const ip = uniqueIp();
		await failedSignIns(user.email, 3, () => ({ "X-Forwarded-For": ip }));
		const res = await api()
			.post(SIGN_IN)
			.set("X-Forwarded-For", ip)
			.send({ email: user.email, password: user.password });
		expect(res.status).toBe(429);
		expect(res.body).toEqual(TOO_MANY);
		expect(Number(res.headers["x-retry-after"])).toBeGreaterThan(0);
		expect(Number(res.headers["x-retry-after"])).toBeLessThanOrEqual(10);
		expect(res.headers["set-cookie"]).toBeUndefined();
	});

	it("is per IP: another client IP is not limited", async () => {
		const user = await registerUser();
		const ip = uniqueIp();
		await failedSignIns(user.email, 5, () => ({ "X-Forwarded-For": ip }));
		const other = await api()
			.post(SIGN_IN)
			.set("X-Forwarded-For", uniqueIp())
			.send({ email: user.email, password: user.password });
		expect(other.status).toBe(200);
	});
});

describe("sign-up", () => {
	it("gets 429 from the 4th request from one IP within 10 s", async () => {
		const ip = uniqueIp();
		const statuses = [];
		for (let i = 0; i < 5; i++) {
			const res = await api()
				.post(SIGN_UP)
				.set("X-Forwarded-For", ip)
				.send({ name: "A", email: `a${i}@example.test`, password: "secret-pw-1" });
			statuses.push(res.status);
		}
		expect(statuses).toEqual([200, 200, 200, 429, 429]);
		// The refused ones created nothing.
		expect(await mongoose.connection.db.collection("user").countDocuments()).toBe(3);
	});
});

describe("delete-user", () => {
	it("is limited like sign-in: wrong-password attempts from one IP get 429 from the 4th within 10 s; nothing is deleted", async () => {
		const user = await registerUser();
		const ip = uniqueIp();
		const statuses = [];
		for (let i = 0; i < 6; i++) {
			const res = await authed("post", "/api/auth/delete-user", user.token)
				.set("X-Forwarded-For", ip)
				.send({ password: "wrong-password" });
			statuses.push(res.status);
			if (res.status === 429) expect(res.body).toEqual(TOO_MANY);
		}
		expect(statuses).toEqual([400, 400, 400, 429, 429, 429]);
		// Even the right password is refused while limited, and another IP is not limited.
		const limited = await authed("post", "/api/auth/delete-user", user.token)
			.set("X-Forwarded-For", ip)
			.send({ password: user.password });
		expect(limited.status).toBe(429);
		expect(await mongoose.connection.db.collection("user").countDocuments()).toBe(1);
		expect(await mongoose.connection.db.collection("account").countDocuments()).toBe(1);
		const other = await authed("post", "/api/auth/delete-user", user.token)
			.set("X-Forwarded-For", uniqueIp())
			.send({ password: "wrong-password" });
		expect(other.status).toBe(400);
	});
});

describe("storage (ADR 0024: database storage works on MongoDB)", () => {
	it("keeps the counters in the rateLimit collection, keyed by IP and path", async () => {
		const user = await registerUser();
		const ip = uniqueIp();
		await failedSignIns(user.email, 3, () => ({ "X-Forwarded-For": ip }));
		const docs = await counters();
		expect(docs.length).toBeGreaterThan(0);
		expect(docs.find((d) => d.key === `${ip}|/sign-in/email`)).toMatchObject({
			count: 3,
			lastRequest: expect.any(Number),
		});
	});

	it("holds across app instances (a restart or a second Cloud Run instance): a new app is limited at once", async () => {
		const user = await registerUser();
		const ip = uniqueIp();
		await failedSignIns(user.email, 3, () => ({ "X-Forwarded-For": ip }));
		const second = createApp();
		const res = await request(second)
			.post(SIGN_IN)
			.set("Origin", ORIGIN)
			.set("X-Forwarded-For", ip)
			.send({ email: user.email, password: user.password });
		expect(res.status).toBe(429);
	});
});

describe("the client IP", () => {
	const keys = async () => (await counters()).map((d) => d.key);

	it("a spoofed X-Forwarded-For can't dodge the limit: the proxy appends the real IP last, and that is the one used", async () => {
		const user = await registerUser();
		const real = "203.0.113.9";
		const statuses = await failedSignIns(user.email, 8, (i) => ({
			"X-Forwarded-For": `1.2.3.${i}, ${real}`,
		}));
		expect(statuses).toEqual([401, 401, 401, 429, 429, 429, 429, 429]);
		const signInKeys = (await keys()).filter((k) => k.endsWith("|/sign-in/email"));
		expect(signInKeys).toEqual([`${real}|/sign-in/email`]);
	});

	it("a client-sent client-IP header is ignored: the app overwrites it from req.ip", async () => {
		const user = await registerUser();
		const real = uniqueIp();
		const statuses = await failedSignIns(user.email, 6, (i) => ({
			"X-Forwarded-For": real,
			[CLIENT_IP_HEADER]: `8.8.8.${i}`,
		}));
		expect(statuses).toEqual([401, 401, 401, 429, 429, 429]);
		const signInKeys = (await keys()).filter((k) => k.endsWith("|/sign-in/email"));
		expect(signInKeys).toEqual([`${real}|/sign-in/email`]);
	});

	it("a client-sent client-IP header is ignored when there is no X-Forwarded-For either", async () => {
		const app = createApp({ trustProxyHops: 0 });
		const send = (body) => request(app).post(SIGN_IN).set("Origin", ORIGIN).send(body);
		const statuses = await failedSignIns(
			"nobody@example.test",
			5,
			(i) => ({ [CLIENT_IP_HEADER]: `8.8.8.${i}` }),
			send
		);
		expect(statuses).toEqual([401, 401, 401, 429, 429]);
		expect((await keys()).filter((k) => k.startsWith("8.8.8."))).toEqual([]);
	});

	it("with trustProxyHops: 0, X-Forwarded-For is ignored entirely", async () => {
		const app = createApp({ trustProxyHops: 0 });
		const send = (body) => request(app).post(SIGN_IN).set("Origin", ORIGIN).send(body);
		const statuses = await failedSignIns(
			"nobody@example.test",
			6,
			(i) => ({ "X-Forwarded-For": `9.9.9.${i}, 203.0.113.${i}` }),
			send
		);
		expect(statuses).toEqual([401, 401, 401, 429, 429, 429]);
		const signInKeys = (await keys()).filter((k) => k.endsWith("|/sign-in/email"));
		expect(signInKeys).toHaveLength(1);
		expect(signInKeys[0]).not.toMatch(/^(9\.9\.9\.|203\.0\.113\.)/);
	});
});
