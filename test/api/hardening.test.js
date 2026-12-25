// M4 step 6: the error handler, the unknown-route 404, helmet, trust proxy and log redaction. Most tests build their own
// app with createApp() so they can add a test-only route or capture the log; none of them adds a production route.
import { ACCOUNT_HEADER } from "@app/shared";
import { Agent, request as httpRequest } from "node:http";
import { Writable } from "node:stream";
import request from "supertest";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import { parseTrustProxyHops } from "../../server/config.ts";
import { createLogger, serializeError, traceFields } from "../../server/logger.ts";
import { HttpError } from "../../server/middleware/errors.ts";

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
import { publishBody } from "./sync-helpers.js";

useDatabase();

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
		text: () => chunks.join(""),
		lines: () =>
			chunks
				.join("")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l)),
	};
}

const SECRET = "mongodb://admin:hunter2@db.internal:27017 at /srv/app/secret.js:42";

describe("error handler", () => {
	const routes = (app) => {
		app.get("/api/test/throw", () => {
			throw new Error(SECRET);
		});
		app.get("/api/test/reject", async () => {
			throw new Error(SECRET);
		});
		app.get("/api/test/param/:p", (_req, res) => res.json({}));
		app.get("/api/test/http", () => {
			throw new HttpError(409, "conflict", "Already there");
		});
	};

	it("a handler that throws gets a JSON 500 with no internals and the app keeps answering", async () => {
		const cap = capturedLogger();
		const app = createApp({ logger: cap.logger, routes });
		for (const path of ["/api/test/throw", "/api/test/reject"]) {
			const res = await request(app).get(path);
			expect(res.status).toBe(500);
			expect(res.headers["content-type"]).toMatch(/application\/json/);
			expect(res.body).toEqual({ error: { code: "internal", message: "Something went wrong" } });
			expect(res.text).not.toContain("hunter2");
			expect(res.text).not.toContain("secret.js");
		}
		expect((await request(app).get("/api/test/http")).body).toEqual({
			error: { code: "conflict", message: "Already there" },
		});
		// The detail is in the log, with the request id.
		// The detail is logged once per failed request, at error level, with the request id.
		const failed = cap.lines().filter((l) => l.err?.message === SECRET);
		expect(failed).toHaveLength(2);
		expect(failed[0].level).toBe(50);
		expect(failed[0].req.id).toEqual(expect.any(String));
	});

	it("#423: a request without an answer in time gets a 503, and its late end harms nothing", async () => {
		const cap = capturedLogger();
		let finish;
		const app = createApp({
			logger: cap.logger,
			answerTimeoutMs: 50,
			routes: (on) => {
				on.get("/api/test/late", async (_req, res) => {
					await new Promise((resolve) => (finish = resolve));
					res.json({ late: true });
				});
				on.get("/api/test/quick", (_req, res) => res.json({ port: res.socket.remotePort }));
			},
		});
		const server = app.listen(0);
		// One connection, so the late answer meets the next request on it
		const agent = new Agent({ keepAlive: true, maxSockets: 1 });
		onTestFinished(() => {
			agent.destroy();
			server.close();
		});
		const late = await request(server).get("/api/test/late").agent(agent);
		expect(late.status).toBe(503);
		expect(late.body.error.code).toBe("unavailable");
		const before = await request(server).get("/api/test/quick").agent(agent);
		finish();
		await new Promise((resolve) => setImmediate(resolve));
		const after = await request(server).get("/api/test/quick").agent(agent);
		expect(after.status).toBe(200);
		expect(after.body.port).toBe(before.body.port);
		expect(cap.lines().filter((l) => l.level === 50)).toHaveLength(1);
	});

	it("#423: a request that has had its 503 doesn't start its work after all", async () => {
		const user = await registerUser();
		const app = createApp({ logger: createLogger({ level: "silent" }), answerTimeoutMs: 50 });
		const sessions = mongoose.mongo.Collection.prototype;
		const findOne = sessions.findOne;
		vi.spyOn(sessions, "findOne").mockImplementation(async function (...args) {
			await new Promise((resolve) => setTimeout(resolve, 150));
			return findOne.apply(this, args);
		});
		const aggregate = sessions.aggregate;
		vi.spyOn(sessions, "aggregate").mockImplementation(function (...args) {
			const cursor = aggregate.apply(this, args);
			const toArray = cursor.toArray.bind(cursor);
			cursor.toArray = async () => {
				await new Promise((resolve) => setTimeout(resolve, 150));
				return toArray();
			};
			return cursor;
		});
		onTestFinished(() => vi.restoreAllMocks());
		const res = await request(app)
			.post("/api/library")
			.set({ Origin: ORIGIN, Cookie: user.token, [ACCOUNT_HEADER]: user.id })
			.send(publishBody());
		expect(res.status).toBe(503);
		await new Promise((resolve) => setTimeout(resolve, 400));
		expect(await mongoose.connection.collection("publicProtocols").countDocuments()).toBe(0);
	});

	it("#423: a body that arrives too slowly is no error of the server's", async () => {
		const cap = capturedLogger();
		const server = createApp({ logger: cap.logger, answerTimeoutMs: 50 }).listen(0);
		onTestFinished(() => void server.close());
		const status = await new Promise((resolve, reject) => {
			const headers = { "Content-Type": "application/json", "Content-Length": 100, Origin: ORIGIN };
			const { port } = server.address();
			const slow = httpRequest({ port, path: "/api/sync", method: "POST", headers }, (res) => {
				resolve(res.statusCode);
				slow.destroy();
			});
			slow.on("error", reject);
			slow.write("{");
		});
		expect(status).toBe(408);
		expect(cap.lines().filter((l) => l.level >= 50)).toEqual([]);
	});

	it("client errors raised by Express keep their 4xx: a malformed %-escape is 400, an unknown charset 415", async () => {
		const cap = capturedLogger();
		const app = createApp({ logger: cap.logger, routes });
		const escape = await request(app).get("/api/test/param/%E0%A4%A");
		expect(escape.status).toBe(400);
		expect(escape.body).toEqual({ error: { code: "bad_request", message: "Bad request" } });
		const charset = await request(app)
			.post("/api/library")
			.set("content-type", "application/json; charset=klingon")
			.send("{}");
		expect(charset.status).toBe(415);
		expect(charset.body).toEqual({
			error: { code: "unsupported_media_type", message: "Unsupported media type" },
		});
		expect(cap.lines().filter((l) => l.level >= 50)).toEqual([]);
	});

	it("#423: a body that isn't JSON is 415, and not an empty one", async () => {
		const user = await registerUser();
		const res = await authed("post", "/api/sync", user.token).type("text/plain").send("{}");
		expect(res.status).toBe(415);
		expect(res.body.error.code).toBe("unsupported_media_type");
	});

	it("malformed JSON is 400 bad_request and an oversize body is 413 payload_too_large", async () => {
		const bad = await api()
			.post("/api/library")
			.set("content-type", "application/json")
			.send("{not json");
		expect(bad.status).toBe(400);
		expect(bad.body).toEqual({ error: { code: "bad_request", message: "Invalid request body" } });

		// An endpoint with the default limit (sync and the library allow more).
		const big = await api()
			.post("/api/auth/sign-in/email")
			.send({ email: "a@example.test", password: "x".repeat(200 * 1024) });
		expect(big.status).toBe(413);
		expect(big.body).toEqual({
			error: { code: "payload_too_large", message: "Request body too large" },
		});
	});

	it("a request without a body is handled like an empty one", async () => {
		const user = await registerUser();
		const res = await authed("post", "/api/sync", user.token);
		expect(res.status).toBe(400);
		expect(res.body).toEqual({
			error: {
				code: "bad_request",
				message: "Invalid fields: changes, cursor",
				fields: ["changes", "cursor"],
			},
		});
	});
});

describe("unknown /api paths", () => {
	it("answer a JSON 404 for any method", async () => {
		for (const method of ["get", "post", "delete"]) {
			const res = await api()[method]("/api/nope");
			expect(res.status).toBe(404);
			expect(res.body).toEqual({ error: { code: "not_found", message: "Not found" } });
		}
		const nested = await api().get("/api/sync/does-not-exist");
		expect(nested.status).toBe(404);
		expect(nested.body.error.code).toBe("not_found");
	});
});

describe("helmet", () => {
	it("sets the security headers and a CSP that fits the SPA", async () => {
		const res = await api().get("/api/health");
		expect(res.headers["x-content-type-options"]).toBe("nosniff");
		expect(res.headers["x-frame-options"]).toBeDefined();
		expect(res.headers["x-powered-by"]).toBeUndefined();
		const csp = res.headers["content-security-policy"];
		expect(csp).toContain("default-src 'self'");
		expect(csp).toContain("script-src 'self'");
		expect(csp.split(";")).toContain("style-src 'self'");
		expect(csp.split(";")).toContain("font-src 'self'");
		expect(csp).not.toContain("https:");
		expect(csp).toContain("img-src 'self' data:");
		expect(csp).toContain("connect-src 'self'");
		expect(csp).toContain("frame-ancestors 'none'");
		expect(csp).toContain("object-src 'none'");
		expect(csp).not.toContain("unsafe-inline");
	});

	it("sets them on error responses too", async () => {
		const res = await api().get("/api/nope");
		expect(res.headers["content-security-policy"]).toBeDefined();
		expect(res.headers["x-content-type-options"]).toBe("nosniff");
	});
});

describe("trust proxy", () => {
	const routes = (app) => app.get("/api/test/ip", (req, res) => res.json({ ip: req.ip }));

	it("with 1 hop, a spoofed X-Forwarded-For gives the last hop, not the client-supplied address", async () => {
		const app = createApp({ logger: createLogger({ level: "silent" }), trustProxyHops: 1, routes });
		const res = await request(app).get("/api/test/ip").set("X-Forwarded-For", "1.2.3.4, 9.9.9.9");
		expect(res.body.ip).toBe("9.9.9.9");
	});

	it("with 0 hops, X-Forwarded-For is ignored", async () => {
		const app = createApp({ logger: createLogger({ level: "silent" }), trustProxyHops: 0, routes });
		const res = await request(app).get("/api/test/ip").set("X-Forwarded-For", "1.2.3.4, 9.9.9.9");
		expect(res.body.ip).not.toBe("1.2.3.4");
		expect(res.body.ip).not.toBe("9.9.9.9");
	});

	it("TRUST_PROXY_HOPS: default 1, integers accepted, anything else rejected", () => {
		expect(parseTrustProxyHops(undefined)).toBe(1);
		expect(parseTrustProxyHops("")).toBe(1);
		expect(parseTrustProxyHops("0")).toBe(0);
		expect(parseTrustProxyHops("2")).toBe(2);
		for (const bad of ["abc", "-1", "1.5", "true", "1e3"])
			expect(() => parseTrustProxyHops(bad)).toThrow(/TRUST_PROXY_HOPS/);
	});
});

describe("request logging", () => {
	it("a sign-in through Better Auth leaves neither the password, nor the session cookie, nor the credentials headers in the log", async () => {
		const cap = capturedLogger();
		const app = createApp({ logger: cap.logger });
		const user = await registerUser({ password: "correct-horse-battery" });
		const signIn = (password, extra = {}) => {
			let req = request(app)
				.post("/api/auth/sign-in/email")
				.set("Origin", ORIGIN)
				.set("X-Forwarded-For", uniqueIp());
			for (const [name, value] of Object.entries(extra)) req = req.set(name, value);
			return req.send({ email: user.email, password });
		};
		const ok = await signIn("correct-horse-battery", {
			Authorization: "Bearer super-secret-bearer",
			"x-auth-token": "super-secret-token",
		});
		expect(ok.status).toBe(200);
		expect((await signIn("wrong-password-123")).status).toBe(401);
		// The session cookie goes out on a private request and comes back in a Set-Cookie header.
		const sessionCookie = cookieHeader(ok);
		const private_ = await request(app)
			.post("/api/sync")
			.set("Origin", ORIGIN)
			.set("Cookie", sessionCookie)
			.set(ACCOUNT_HEADER, ok.body.user.id)
			.send({ cursor: 0, changes: [] });
		expect(private_.status).toBe(200); // signed in
		const out = await request(app)
			.post("/api/auth/sign-out")
			.set("Origin", ORIGIN)
			.set("Cookie", sessionCookie)
			.set(ACCOUNT_HEADER, ok.body.user.id)
			.send({});
		expect(out.status).toBe(200);

		const text = cap.text();
		expect(cap.lines().length).toBeGreaterThan(0);
		const sessionToken = decodeURIComponent(sessionCookie.split("=")[1]).split(".")[0];
		const secrets = [
			"correct-horse-battery",
			"wrong-password-123",
			"super-secret-bearer",
			"super-secret-token",
			sessionCookie,
			sessionToken,
			ok.body.token,
		];
		for (const secret of secrets) expect(text).not.toContain(secret);
		// It does log the request: id, method, path and status, and nothing else about it (#223).
		const entries = cap.lines().filter((l) => l.req);
		expect(entries.length).toBeGreaterThanOrEqual(4);
		for (const { req, res } of entries) {
			expect(Object.keys(req).sort()).toEqual(["id", "method", "url"]);
			expect(Object.keys(res)).toEqual(["statusCode"]);
		}
		expect(entries.map(({ req, res }) => [req.method, req.url, res.statusCode])).toContainEqual([
			"POST",
			"/api/auth/sign-in/email",
			200,
		]);
	});

	it("#223: a failed database write logs its type and code, not the document or MongoDB's message", async () => {
		const cap = capturedLogger();
		const db = mongoose.connection.db;
		await db.collection("unique").createIndex({ note: 1 }, { unique: true });
		await db.collection("unique").insertOne({ note: "my knee hurts" });
		const app = createApp({
			logger: cap.logger,
			routes: (app) => {
				app.get("/api/test/duplicate", async () => {
					await db.collection("unique").insertOne({ note: "my knee hurts" });
				});
				app.get("/api/test/cause", async () => {
					await db
						.collection("unique")
						.insertOne({ note: "my knee hurts" })
						.catch((cause) => {
							throw new Error("Saving failed", { cause });
						});
				});
			},
		});
		for (const path of ["/api/test/duplicate", "/api/test/cause"])
			expect((await request(app).get(path)).status).toBe(500);
		expect(cap.text()).not.toContain("knee");
		const logged = cap.lines().map((l) => l.err);
		expect(logged).toContainEqual({
			type: "MongoServerError",
			code: 11000,
			stack: expect.stringMatching(/^MongoServerError\n\s+at /),
		});
		expect(logged).toContainEqual({
			type: "Error",
			message: "Saving failed",
			stack: expect.stringMatching(/^Error: Saving failed\n\s+at /),
			cause: expect.objectContaining({ type: "MongoServerError", code: 11000 }),
		});
	});

	it("#223: an error of the JavaScript engine doesn't bring the query string into the log", async () => {
		const cap = capturedLogger();
		const routes = (app) =>
			app.get("/api/test/url", (req) => void new Request(`http://x:99999${req.originalUrl}`));
		const app = createApp({ logger: cap.logger, routes });
		const res = await request(app).get("/api/test/url?token=query-token");
		expect(res.status).toBe(500);
		const logged = cap.lines().find((l) => l.err);
		expect(logged.err).toMatchObject({
			type: "TypeError",
			stack: expect.stringMatching(/\n\s+at /),
		});
		expect(cap.text()).not.toContain("query-token");
	});

	it.each([
		["a Host with an impossible port", { Host: "x:99999" }],
		["a Host with a login", { Host: "someone:secret@example.test" }],
		["a Host that isn't a name", { Host: "a b" }],
		["a Host with the path of an endpoint we don't use", { Host: "x/api/auth/callback/google?" }],
		["an X-Forwarded-Proto that isn't a protocol", { "X-Forwarded-Proto": "1 2" }],
		["an X-Forwarded-Proto for something else than the web", { "X-Forwarded-Proto": "foo" }],
		["an X-Forwarded-Proto with a path", { "X-Forwarded-Proto": "http://x/api/auth/ok?" }],
	])("#307: %s is the client's mistake: 400, and no error in the log", async (_, headers) => {
		const cap = capturedLogger();
		const app = createApp({ logger: cap.logger });
		for (const send of [
			request(app).get("/api/auth/get-session"),
			request(app)
				.post("/api/auth/sign-in/email")
				.send({ email: "a@example.test", password: "password-a" }),
		]) {
			const res = await send.set({ origin: ORIGIN, "x-forwarded-for": uniqueIp(), ...headers });
			expect(res.status).toBe(400);
			expect(res.body).toEqual({ error: { code: "bad_request", message: "Bad request" } });
		}
		expect(cap.lines().filter((l) => l.level >= 50)).toEqual([]);
	});

	it.each([
		["https behind a proxy", { Host: "app.example.test", "X-Forwarded-Proto": "https" }],
		["an IPv6 address with a port", { Host: "[::1]:5000" }],
	])("#307: %s is fine", async (_, headers) => {
		const res = await api().get("/api/auth/get-session?x=1").set(headers);
		expect(res.status).toBe(200);
	});

	it("#223: a request whose client went away is logged without a status", async () => {
		const cap = capturedLogger();
		const reached = Promise.withResolvers();
		const app = createApp({
			logger: cap.logger,
			routes: (app) => void app.get("/api/test/slow", () => reached.resolve()),
		});
		const aborted = request(app).get("/api/test/slow");
		aborted.end(() => {});
		await reached.promise;
		aborted.abort();
		await vi.waitFor(() => expect(cap.lines()).toHaveLength(1), { timeout: 5000 });
		expect(cap.lines()[0].res).toEqual({ statusCode: null });
	});

	describe("#223: serializeError", () => {
		it("ends a circular chain of causes", () => {
			const a = new Error("a");
			const b = new Error("b", { cause: a });
			a.cause = b;
			expect(serializeError(a)).toMatchObject({ message: "a", cause: { message: "b" } });
		});

		it.each([
			["no constructor", Object.assign(new Error("my knee hurts"), { constructor: undefined })],
			["a class without a name", new (class extends Error {})("my knee hurts")],
			["a stack that isn't text", Object.assign(new Error("my knee hurts"), { stack: [] })],
		])("leaves out the message of an error with %s", (_, error) => {
			const logged = serializeError(error);
			expect(logged).toMatchObject({ type: "UnknownError" });
			expect(JSON.stringify(logged)).not.toContain("knee");
		});

		it("doesn't take a line of the message for a stack frame", () => {
			class MongoServerError extends Error {}
			const { stack } = serializeError(new MongoServerError("day 1\n  at the gym my knee hurts"));
			expect(stack).toMatch(/^MongoServerError\n\s+at /);
			expect(stack).not.toContain("knee");
		});

		it("keeps an error's message out of the line's own text", () => {
			class MongoServerError extends Error {}
			const cap = capturedLogger();
			const error = new MongoServerError("my knee hurts");
			cap.logger.error(error);
			cap.logger.error({ err: error });
			cap.logger.error({ err: error }, undefined);
			cap.logger.error({ err: error }, "Saving failed");
			expect(cap.lines().map((l) => l.message)).toEqual([
				"Unexpected error",
				"Unexpected error",
				"Unexpected error",
				"Saving failed",
			]);
			expect(cap.text()).not.toContain("knee");
		});
	});

	describe("#29: what Google reads", () => {
		const TRACE = "105445aa7843bc8bf206b12000100000";
		const FIELD = "logging.googleapis.com/trace";
		const routes = (app) =>
			app.get("/api/test/throw", () => {
				class MongoServerError extends Error {}
				throw new MongoServerError("my knee hurts");
			});

		it("gives each level its severity", () => {
			const cap = capturedLogger("trace");
			for (const level of ["trace", "debug", "info", "warn", "error", "fatal"])
				cap.logger[level](level);
			expect(cap.lines().map((l) => [l.message, l.severity])).toEqual([
				["trace", "DEBUG"],
				["debug", "DEBUG"],
				["info", "INFO"],
				["warn", "WARNING"],
				["error", "ERROR"],
				["fatal", "CRITICAL"],
			]);
		});

		it("puts a server fault's stack where Error Reporting looks, without the error's message", async () => {
			const cap = capturedLogger();
			await request(createApp({ logger: cap.logger, routes })).get("/api/test/throw");
			const [line, ...others] = cap.lines().filter((l) => l.stack_trace);
			expect(others).toEqual([]);
			expect(line).toMatchObject({ severity: "ERROR", message: expect.any(String) });
			expect(line.stack_trace).toMatch(/^MongoServerError\n\s+at /);
			expect(cap.text()).not.toContain("knee");
		});

		it("does so for an error logged by itself, and not for a warning or a client's mistake", async () => {
			const cap = capturedLogger();
			cap.logger.error(new Error("boom"));
			cap.logger.fatal({ err: new Error("boom") }, "It ended");
			cap.logger.warn({ err: new Error("boom") }, "It went on");
			cap.logger.error("No error object");
			await request(createApp({ logger: cap.logger })).get("/api/nope");
			expect(cap.lines().map((l) => /^Error: boom\n\s+at /.test(l.stack_trace))).toEqual([
				true,
				true,
				false,
				false,
				false,
			]);
		});

		describe("#329: a sign-up that fails while its account is stored", () => {
			const signUps = async (count) => {
				const cap = capturedLogger();
				const app = createApp({ logger: cap.logger });
				const signUp = () =>
					request(app)
						.post("/api/auth/sign-up/email")
						.set("Origin", ORIGIN)
						.set("X-Forwarded-For", uniqueIp())
						.send({ name: "Ann", email: "ann@example.com", password: "correct-horse-1" });
				const answers = await Promise.all(Array.from({ length: count }, signUp));
				const logged = cap.lines().filter(({ message }) => message === "Failed to create user");
				return {
					statuses: answers.map(({ status }) => status).sort(),
					severities: logged.map(({ severity }) => severity),
				};
			};

			it("is a warning when another one with the same email was first", async () => {
				expect(await signUps(2)).toEqual({ statuses: [200, 422], severities: ["WARNING"] });
			});

			it.each([
				["a duplicate key", { code: 11000 }, "WARNING"],
				["any other error of the database", { code: 8000 }, "ERROR"],
			])("%s: %o is logged as %s", async (_, error, severity) => {
				const { insertOne } = mongoose.mongo.Collection.prototype;
				const spy = vi
					.spyOn(mongoose.mongo.Collection.prototype, "insertOne")
					.mockImplementation(function (...args) {
						if (this.collectionName !== "user") return insertOne.apply(this, args);
						return Promise.reject(new mongoose.mongo.MongoServerError(error));
					});
				try {
					expect(await signUps(1)).toEqual({ statuses: [422], severities: [severity] });
				} finally {
					spy.mockRestore();
				}
			});
		});

		it("a sign-in that Better Auth refuses is a warning, so that nobody can make the app send alerts", async () => {
			const cap = capturedLogger();
			const app = createApp({ logger: cap.logger });
			const signIn = (headers, extra) =>
				request(app)
					.post("/api/auth/sign-in/email")
					.set({ "x-forwarded-for": uniqueIp(), ...headers })
					.send({ email: "a@example.test", password: "password-a", ...extra });
			const elsewhere = "https://evil.example";
			const answers = [
				await signIn({ origin: elsewhere }),
				await signIn({ origin: ORIGIN }, { callbackURL: elsewhere }),
				await signIn({
					origin: elsewhere,
					"sec-fetch-site": "cross-site",
					"sec-fetch-mode": "navigate",
					"sec-fetch-dest": "document",
				}),
			];
			expect(answers.map((res) => res.status)).toEqual([403, 403, 403]);
			const refusals = cap.lines().filter((l) => l.component === "better-auth");
			// Without the address, which can be of any length and hold request data (#423)
			expect(refusals.map((l) => [l.severity, l.message.split("(")[0].trim()])).toEqual([
				["WARNING", "Invalid origin"],
				["WARNING", "Invalid callbackURL"],
				["WARNING", "Blocked cross-site navigation login attempt"],
			]);
			expect(cap.lines().filter((l) => l.level >= 50)).toEqual([]);
		});

		it("names the request's trace once, when the project is known", async () => {
			vi.stubEnv("GOOGLE_CLOUD_PROJECT", "some-project");
			try {
				const cap = capturedLogger();
				const app = createApp({ logger: cap.logger, routes });
				await request(app).get("/api/nope").set("x-cloud-trace-context", `${TRACE}/123;o=1`);
				await request(app).get("/api/nope");
				const [traced, untraced] = cap.lines();
				expect(traced[FIELD]).toBe(`projects/some-project/traces/${TRACE}`);
				expect(cap.text().split(FIELD)).toHaveLength(2);
				expect(untraced).not.toHaveProperty([FIELD]);
			} finally {
				vi.unstubAllEnvs();
			}
		});

		it.each([
			["no header", undefined, "p"],
			["no project", `${TRACE}/1`, ""],
			["a header that isn't a trace", "my knee hurts", "p"],
			["a longer id", `${TRACE}0/1`, "p"],
		])("names no trace with %s", (_, header, project) => {
			expect(traceFields(header, project)).toEqual({});
		});
	});

	it("logs the path without its query string", async () => {
		const cap = capturedLogger();
		await request(createApp({ logger: cap.logger })).get(
			"/api/nope?password=query-secret&token=query-token"
		);
		expect(cap.text()).not.toMatch(/query-secret|query-token/);
		expect(cap.lines().find((l) => l.req)?.req.url).toBe("/api/nope");
	});

	it("redacts a password field and Set-Cookie wherever the logger sees them", () => {
		const cap = capturedLogger();
		cap.logger.info(
			{ password: "p1", user: { password: "p2" }, res: { headers: { "set-cookie": "sid=abc" } } },
			"x"
		);
		expect(cap.text()).not.toMatch(/p1|p2|sid=abc/);
	});
});
