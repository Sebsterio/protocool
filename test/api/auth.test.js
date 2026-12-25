// Better Auth (M4 step 8, ADR 0024): sign-up, sign-in, the session, sign-out, the cookie, #33, #36 (sessions) and #37.
// It replaces the M2 tests of the JWT endpoints (GET /api/auth, POST /api/auth/register|login|delete), which are gone.
// Rate limits are in auth-rate-limit.test.js and account deletion (#39) in auth-delete.test.js.
import { ACCOUNT_HEADER } from "@app/shared";
import { fromNodeHeaders } from "better-auth/node";
import pino from "pino";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import { createAuthProvider } from "../../server/auth.ts";

import { startServer, useChildServer } from "./child-server.js";
import {
	ORIGIN,
	api,
	app,
	authed,
	cookieHeader,
	mongoose,
	registerUser,
	uniqueIp,
	useDatabase,
} from "./helpers.js";

useDatabase();
useChildServer();

const DAY = 24 * 60 * 60 * 1000;
const SESSION_COOKIE = "better-auth.session_token";
const collection = (name) => mongoose.connection.db.collection(name);

const signUp = (body, ip = uniqueIp()) =>
	api().post("/api/auth/sign-up/email").set("X-Forwarded-For", ip).send(body);
const signIn = (body, ip = uniqueIp()) =>
	api().post("/api/auth/sign-in/email").set("X-Forwarded-For", ip).send(body);
const getSession = (cookie) =>
	api()
		.get("/api/auth/get-session")
		.set("Cookie", cookie ?? "");

describe("POST /api/auth/sign-up/email", () => {
	it("200 { token, user }; the user id is a 24-character hex string", async () => {
		const res = await signUp({ name: "Ann", email: "ann@example.test", password: "secret-pw-1" });
		expect(res.status).toBe(200);
		expect(res.body.user).toMatchObject({
			name: "Ann",
			email: "ann@example.test",
			emailVerified: false,
		});
		expect(res.body.user.id).toMatch(/^[0-9a-f]{24}$/);
		expect(res.body.token).toEqual(expect.any(String));
	});

	it("signs the user in: the cookie opens a session for that user", async () => {
		const res = await signUp({ name: "Ann", email: "ann@example.test", password: "secret-pw-1" });
		const session = await getSession(cookieHeader(res));
		expect(session.body.user).toMatchObject({
			id: res.body.user.id,
			name: "Ann",
			email: "ann@example.test",
		});
	});

	it("stores a scrypt hash, not the password, and the password nowhere else", async () => {
		const res = await signUp({ name: "Ann", email: "ann@example.test", password: "secret-pw-1" });
		const account = await collection("account").findOne({ providerId: "credential" });
		expect(account.password).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
		expect(account.password).not.toContain("secret-pw-1");
		expect(JSON.stringify(await collection("user").find({}).toArray())).not.toContain(
			"secret-pw-1"
		);
		expect(res.body.user.id).toBe(String(account.userId));
	});

	it("stores no key the client adds (isAdmin, _id, id)", async () => {
		const res = await signUp({
			name: "Ann",
			email: "ann@example.test",
			password: "secret-pw-1",
			isAdmin: true,
			role: "admin",
			_id: "000000000000000000000001",
			id: "000000000000000000000002",
		});
		expect(res.status).toBe(200);
		const raw = await collection("user").findOne({ email: "ann@example.test" });
		expect(Object.keys(raw).sort()).toEqual([
			"_id",
			"createdAt",
			"email",
			"emailVerified",
			"name",
			"ownerWrites", // the server's own (owner.ts)
			"updatedAt",
		]);
		expect(String(raw._id)).not.toMatch(/^00000000000000000000000[12]$/);
	});

	it("400 VALIDATION_ERROR when name, email or password is missing; nothing is created", async () => {
		const full = { name: "A", email: "a@example.test", password: "secret-pw-1" };
		for (const key of Object.keys(full)) {
			const body = { ...full };
			delete body[key];
			const res = await signUp(body);
			expect(res.status).toBe(400);
			expect(res.body.code).toBe("VALIDATION_ERROR");
			expect(res.body.message).toContain(`body.${key}`);
		}
		expect(await collection("user").countDocuments()).toBe(0);
	});

	it("400 PASSWORD_TOO_SHORT under 8 characters", async () => {
		const res = await signUp({ name: "A", email: "a@example.test", password: "short" });
		expect(res.status).toBe(400);
		expect(res.body.code).toBe("PASSWORD_TOO_SHORT");
		expect(await collection("user").countDocuments()).toBe(0);
	});

	// ADR 0024 accepts that sign-up reveals a taken email (there is no email verification in v1).
	it("422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL for a duplicate email, also in another case; no second user, no cookie", async () => {
		const user = await registerUser();
		for (const email of [user.email, user.email.toUpperCase()]) {
			const res = await signUp({ name: "Other", email, password: "another-pw-1" });
			expect(res.status).toBe(422);
			expect(res.body).toEqual({
				message: "User already exists. Use another email.",
				code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
			});
			expect(res.headers["set-cookie"]).toBeUndefined();
		}
		expect(await collection("user").countDocuments()).toBe(1);
	});

	// #33 ported (Better Auth's validation): an operator object used to match any existing user.
	it("#33: an operator object as email or password is a 400, and nothing is created", async () => {
		await registerUser();
		for (const body of [
			{ name: "X", email: { $ne: null }, password: "secret-pw-1" },
			{ name: "X", email: "x@example.test", password: { $ne: null } },
			{ name: { $ne: null }, email: "x@example.test", password: "secret-pw-1" },
		]) {
			const res = await signUp(body);
			expect(res.status).toBe(400);
			expect(res.body.code).toBe("VALIDATION_ERROR");
			expect(res.headers["set-cookie"]).toBeUndefined();
		}
		expect(await collection("user").countDocuments()).toBe(1);
	});
});

describe("sign-up display name (at most 100 characters, as the old contract had it)", () => {
	const NAME_ERROR = "Name must be 1 to 100 visible characters, and none that turn the text around";
	const body = (name) => ({ name, email: "n@example.test", password: "secret-pw-1" });

	it("400 for a name of 101 characters; nothing is created", async () => {
		const res = await signUp(body("a".repeat(101)));
		expect(res.status).toBe(400);
		expect(res.body.message).toBe(NAME_ERROR);
		expect(res.headers["set-cookie"]).toBeUndefined();
		expect(await collection("user").countDocuments()).toBe(0);
		expect(await collection("account").countDocuments()).toBe(0);
	});

	it("400 for an empty or whitespace-only name; nothing is created", async () => {
		for (const name of ["", " ", "   \t\n "]) {
			const res = await signUp(body(name));
			expect(res.status).toBe(400);
			expect(res.body.message).toBe(NAME_ERROR);
		}
		expect(await collection("user").countDocuments()).toBe(0);
	});

	// Better Auth stores the name as sent, so the bound applies to the raw string (review of #123).
	it("400 for a short name padded past 100 characters with spaces; nothing is created", async () => {
		const res = await signUp(body(`Ann${" ".repeat(200)}`));
		expect(res.status).toBe(400);
		expect(res.body.message).toBe(NAME_ERROR);
		expect(await collection("user").countDocuments()).toBe(0);
	});

	// ADR 0032, the string rule: the name becomes a published protocol's author, and then a source's.
	it.each([
		["a null character", "Ann\u0000"],
		["a line feed", "Ann\nSmith"],
		["a tab", "Ann\tSmith"],
		["a carriage return", "Ann\rSmith"],
		["a unit separator (U+001F)", "Ann\u001fSmith"],
		["a lone high surrogate", "Ann\ud800"],
		["a lone low surrogate", "\udc00Ann"],
		["only a zero-width space (#423)", "\u200b"],
		["only a blank Braille pattern (#423)", "\u2800"],
		["only a Hangul filler (#423)", "\u3164"],
		["a right-to-left override (#423)", "Ann\u202eSmith"],
	])("ADR 0032: 400 for a name with %s; nothing is created", async (_label, name) => {
		const res = await signUp(body(name));
		expect(res.status).toBe(400);
		expect(res.body.message).toBe(NAME_ERROR);
		expect(res.headers["set-cookie"]).toBeUndefined();
		expect(await collection("user").countDocuments()).toBe(0);
	});

	it("ADR 0032: a name with non-ASCII letters, an emoji and inner spaces is fine", async () => {
		const name = "Zoë あ \u{1F4AA} Smith";
		const res = await signUp(body(name));
		expect(res.status).toBe(200);
		expect(res.body.user.name).toBe(name);
	});

	// app.ts doesn't forward /update-user (see "get our JSON 404" below), so this calls Better Auth's API directly,
	// through a second instance on the same database and secret: the hook is part of its options.
	it("ADR 0032: a name change through Better Auth's updateUser follows the same rule", async () => {
		const user = await registerUser({ name: "Ann" });
		const auth = createAuthProvider({
			appOrigin: ORIGIN,
			secret: process.env.BETTER_AUTH_SECRET ?? "",
			logger: pino({ level: "silent" }),
		})();
		const headers = fromNodeHeaders({ cookie: user.token });
		await expect(
			auth.api.updateUser({ headers, body: { name: "Ann\u0000" } })
		).rejects.toMatchObject({
			statusCode: 400,
			body: { message: NAME_ERROR },
		});
		await expect(
			auth.api.updateUser({ headers, body: { name: "x".repeat(101) } })
		).rejects.toMatchObject({ statusCode: 400 });
		await auth.api.updateUser({ headers, body: { name: "Ann B" } });
		expect((await collection("user").findOne({ email: user.email })).name).toBe("Ann B");
	});

	it("200 for a name of exactly 100 characters", async () => {
		const name = "a".repeat(100);
		const res = await signUp(body(name));
		expect(res.status).toBe(200);
		expect(res.body.user.name).toBe(name);
		expect(await collection("user").countDocuments()).toBe(1);
	});

	it("a missing or non-string name still gets Better Auth's own VALIDATION_ERROR", async () => {
		for (const name of [undefined, 42, { $ne: null }, ["a"]]) {
			const res = await signUp(body(name));
			expect(res.status).toBe(400);
			expect(res.body.code).toBe("VALIDATION_ERROR");
			expect(res.body.message).toContain("body.name");
		}
		expect(await collection("user").countDocuments()).toBe(0);
	});
});

describe("request bodies on Better Auth's paths (JSON only, at most 100 kb)", () => {
	const TOO_LARGE = { error: { code: "payload_too_large", message: "Request body too large" } };
	const UNSUPPORTED = {
		error: { code: "unsupported_media_type", message: "Unsupported media type" },
	};

	it("a sign-up JSON body over 100 kb is 413 payload_too_large (our ErrorBody); no user is created", async () => {
		const big = JSON.stringify({
			name: "A",
			email: "big@example.test",
			password: "secret-pw-1",
			padding: "x".repeat(200 * 1024),
		});
		const res = await api()
			.post("/api/auth/sign-up/email")
			.set("X-Forwarded-For", uniqueIp())
			.set("content-type", "application/json")
			.send(big);
		expect(res.status).toBe(413);
		expect(res.body).toEqual(TOO_LARGE);
		expect(await collection("user").countDocuments()).toBe(0);
	});

	it("a JSON body just under the limit is read as before", async () => {
		const res = await signUp({
			name: "A",
			email: "ok@example.test",
			password: "secret-pw-1",
			padding: "x".repeat(90 * 1024),
		});
		expect(res.status).toBe(200);
	});

	it("a text/plain body is 415 unsupported_media_type; nothing is created", async () => {
		const text = JSON.stringify({ name: "A", email: "t@example.test", password: "secret-pw-1" });
		const res = await api()
			.post("/api/auth/sign-up/email")
			.set("X-Forwarded-For", uniqueIp())
			.type("text/plain")
			.send(text);
		expect(res.status).toBe(415);
		expect(res.body).toEqual(UNSUPPORTED);
		expect(await collection("user").countDocuments()).toBe(0);
	});

	it("an application/x-www-form-urlencoded body is 415 unsupported_media_type; nothing is created", async () => {
		const res = await api()
			.post("/api/auth/sign-up/email")
			.set("X-Forwarded-For", uniqueIp())
			.type("form")
			.send({ name: "A", email: "f@example.test", password: "secret-pw-1" });
		expect(res.status).toBe(415);
		expect(res.body).toEqual(UNSUPPORTED);
		expect(await collection("user").countDocuments()).toBe(0);
	});

	it("a JSON sign-in still works", async () => {
		const user = await registerUser();
		const res = await signIn({ email: user.email, password: user.password });
		expect(res.status).toBe(200);
		expect(res.body.user.id).toBe(user.id);
		expect(cookieHeader(res)).toContain(SESSION_COOKIE);
	});

	it("a body-less request (get-session, sign-out) still works", async () => {
		const user = await registerUser();
		expect((await getSession(user.token)).body.user.id).toBe(user.id);
		const out = await authed("post", "/api/auth/sign-out", user.token).set(
			"X-Forwarded-For",
			uniqueIp()
		);
		expect(out.status).toBe(200);
	});
});

describe("only the paths the app uses reach Better Auth", () => {
	const rateLimitRows = () => collection("rateLimit").countDocuments();

	it("GET /api/auth/ok, POST update-user and change-email, and a long unknown path get our JSON 404; no rate-limit row is written", async () => {
		const user = await registerUser();
		const before = await rateLimitRows();
		const requests = [
			api().get("/api/auth/ok"),
			authed("post", "/api/auth/update-user", user.token).send({ name: "Changed" }),
			authed("post", "/api/auth/change-email", user.token).send({
				currentPassword: user.password,
				newPassword: "another-pw-1",
			}),
			api().get(`/api/auth/${"x".repeat(2000)}`),
			api().post("/api/auth/nothing/here").send({}),
		];
		for (const req of requests) {
			const res = await req.set("X-Forwarded-For", uniqueIp());
			expect(res.status).toBe(404);
			expect(res.headers["content-type"]).toMatch(/application\/json/);
			expect(res.body).toEqual({ error: { code: "not_found", message: "Not found" } });
		}
		expect(await rateLimitRows()).toBe(before);
		// Nothing was changed by the unused endpoints.
		expect((await getSession(user.token)).body.user.name).toBe(user.name);
		expect((await signIn({ email: user.email, password: user.password })).status).toBe(200);
	});

	it("a wrong method on an allowed path gets our JSON 404; Better Auth is not reached and no rate-limit row is written", async () => {
		const user = await registerUser();
		const before = await rateLimitRows();
		const requests = [
			api().get("/api/auth/sign-in/email"),
			api().get("/api/auth/sign-up/email"),
			api().put("/api/auth/sign-in/email").send({}),
			api().get("/api/auth/sign-out"),
			api().get("/api/auth/delete-user"),
			api().post("/api/auth/get-session").send({}),
		];
		for (const req of requests) {
			const res = await req.set("X-Forwarded-For", uniqueIp());
			expect(res.status).toBe(404);
			expect(res.headers["content-type"]).toMatch(/application\/json/);
			expect(res.body).toEqual({ error: { code: "not_found", message: "Not found" } });
		}
		expect(await rateLimitRows()).toBe(before);
		expect((await getSession(user.token)).status).toBe(200);
	});

	// Express matches routes case-insensitively and with a trailing slash; only the exact paths reach Better Auth.
	it("a used path in another case or with a trailing slash gets our JSON 404; no rate-limit row is written", async () => {
		const before = await rateLimitRows();
		for (const path of [
			"/API/AUTH/GET-SESSION",
			"/api/auth/Get-Session",
			"/api/auth/GET-session",
			"/api/auth/get-session/",
		]) {
			const res = await api().get(path).set("X-Forwarded-For", uniqueIp());
			expect(res.status).toBe(404);
			expect(res.body).toEqual({ error: { code: "not_found", message: "Not found" } });
		}
		expect(await rateLimitRows()).toBe(before);
	});

	it("the used paths are forwarded: a request to each writes its rate-limit row", async () => {
		const ip = uniqueIp();
		const before = await rateLimitRows();
		const res = await api().get("/api/auth/get-session").set("X-Forwarded-For", ip);
		expect(res.status).toBe(200);
		expect(await rateLimitRows()).toBe(before + 1);
	});
});

describe("POST /api/auth/sign-in/email", () => {
	it("200 with a cookie that opens a session for the user", async () => {
		const user = await registerUser({ name: "Ann" });
		const res = await signIn({ email: user.email, password: user.password });
		expect(res.status).toBe(200);
		expect(res.body.user).toMatchObject({ id: user.id, name: "Ann", email: user.email });
		const session = await getSession(cookieHeader(res));
		expect(session.body.user.id).toBe(user.id);
		expect(
			await collection("session").countDocuments({ userId: new mongoose.Types.ObjectId(user.id) })
		).toBe(2);
	});

	it("takes the email in any case", async () => {
		const user = await registerUser();
		const res = await signIn({ email: user.email.toUpperCase(), password: user.password });
		expect(res.status).toBe(200);
	});

	it("400 VALIDATION_ERROR without email or password", async () => {
		for (const body of [{}, { email: "a@example.test" }, { password: "secret-pw-1" }]) {
			const res = await signIn(body);
			expect(res.status).toBe(400);
			expect(res.body.code).toBe("VALIDATION_ERROR");
		}
	});

	it("401 INVALID_EMAIL_OR_PASSWORD for a wrong password; no cookie, no new session", async () => {
		const user = await registerUser();
		const res = await signIn({ email: user.email, password: "wrong-password" });
		expect(res.status).toBe(401);
		expect(res.body).toEqual({
			message: "Invalid email or password",
			code: "INVALID_EMAIL_OR_PASSWORD",
		});
		expect(res.headers["set-cookie"]).toBeUndefined();
		expect(await collection("session").countDocuments()).toBe(1);
	});

	// https://github.com/Sebsterio/protocool/issues/37 (fixed in M4 step 8 for sign-in; password reset meets it in M6)
	it("#37: an unknown email and a wrong password get the same status, code and message", async () => {
		const user = await registerUser();
		const unknown = await signIn({ email: "nobody@example.test", password: "wrong-password" });
		const wrong = await signIn({ email: user.email, password: "wrong-password" });
		expect(unknown.status).toBe(wrong.status);
		expect(unknown.body).toEqual(wrong.body);
		expect(unknown.body.message).toBe("Invalid email or password");
	});

	// #33 ported: the operator object used to log in as the first user (NoSQL injection).
	it("#33: an operator object as email or password does not sign anyone in", async () => {
		const first = await registerUser({ name: "First" });
		await registerUser({ name: "Second" });
		for (const body of [
			{ email: { $ne: null }, password: first.password },
			{ email: first.email, password: { $ne: null } },
			{ email: { $ne: null }, password: { $ne: null } },
			{ email: { $gt: "" }, password: { $gt: "" } },
		]) {
			const res = await signIn(body);
			expect(res.status).toBe(400);
			expect(res.body.code).toBe("VALIDATION_ERROR");
			expect(res.headers["set-cookie"]).toBeUndefined();
			expect(res.body.token).toBeUndefined();
		}
		// Only the two sign-ups made sessions.
		expect(await collection("session").countDocuments()).toBe(2);
	});
});

describe("#423: what a sign-up may hold", () => {
	const signUp = (changes) =>
		api()
			.post("/api/auth/sign-up/email")
			.set("X-Forwarded-For", uniqueIp())
			.send({
				name: "Ann",
				email: "ann.smith@example.test",
				password: "correct-horse-1",
				...changes,
			});

	it.each([
		["a common password", { password: "Password123" }, "too easy to guess"],
		["one repeated character", { password: "aaaaaaaaaa" }, "too easy to guess"],
		[
			"the email address as the password",
			{ password: "Ann.Smith@example.test" },
			"too easy to guess",
		],
		["the name in the email address", { password: "ann.smith" }, "too easy to guess"],
		["an email address that is too long", { email: `${"a".repeat(245)}@example.test` }, "254"],
		["an image", { image: "data:," }, "no image"],
	])("400 for %s; nothing is created", async (_what, changes, message) => {
		const res = await signUp(changes);
		expect(res.status).toBe(400);
		expect(res.body.message).toContain(message);
		expect(res.headers["set-cookie"]).toBeUndefined();
		expect(await mongoose.connection.collection("user").countDocuments()).toBe(0);
	});

	it("200 for a long email address and an ordinary password", async () => {
		expect((await signUp({ email: `${"a".repeat(60)}@${"b".repeat(60)}.test` })).status).toBe(200);
	});
});

describe("#423: wrong passwords in a row for one email address", () => {
	const signIn = (email, password) =>
		api()
			.post("/api/auth/sign-in/email")
			.set("X-Forwarded-For", uniqueIp())
			.send({ email, password });
	const failures = () => mongoose.connection.collection("signInFailures");
	const waitOver = () => failures().updateMany({}, { $set: { nextAt: new Date(0) } });

	it("after 10, each attempt has to wait, the right password too, and longer each time up to a minute", async () => {
		const user = await registerUser();
		for (let i = 0; i < 10; i++)
			expect((await signIn(user.email, "wrong-password")).status).toBe(401);
		expect((await failures().find().toArray()).map(({ count }) => count)).toEqual([10]);
		const refused = await signIn(user.email.toUpperCase(), user.password);
		expect(refused.status).toBe(429);
		expect(refused.body.message).toContain("Too many attempts");

		const waits = [];
		for (let i = 0; i < 6; i++) {
			const { lastAt, nextAt } = await failures().findOne();
			waits.push((nextAt - lastAt) / 1000);
			await waitOver();
			expect((await signIn(user.email, "wrong-password")).status).toBe(401);
		}
		expect(waits).toEqual([5, 10, 20, 40, 60, 60]);

		await waitOver();
		expect((await signIn(user.email, user.password)).status).toBe(200);
		expect(await failures().countDocuments()).toBe(0);
	});

	it("a browser that has signed in to the account doesn't wait for a stranger's attempts, but for its own", async () => {
		const user = await registerUser();
		const first = await signIn(user.email, user.password);
		await api()
			.post("/api/auth/sign-out")
			.set("Cookie", cookieHeader(first))
			.set(ACCOUNT_HEADER, user.id)
			.send({});
		const cookies = first.headers["set-cookie"];
		const known = cookies.find((cookie) => cookie.startsWith("protocool.known-browser="));
		expect(known).toMatch(/HttpOnly/i);
		const fromKnown = (password, email = user.email) =>
			signIn(email, password).set("Cookie", known.split(";")[0]);

		for (let i = 0; i < 11; i++) await signIn(user.email, "wrong-password");
		expect((await signIn(user.email, user.password)).status).toBe(429);
		expect((await fromKnown(user.password)).status).toBe(200);
		for (let i = 0; i < 10; i++) expect((await fromKnown("wrong-password")).status).toBe(401);
		expect((await fromKnown(user.password)).status).toBe(429);

		// It is good for that account only
		const other = await registerUser();
		for (let i = 0; i < 11; i++) await signIn(other.email, "wrong-password");
		expect((await fromKnown(other.password, other.email)).status).toBe(429);
	});

	it("a cookie from a deleted account doesn't count as known for the next one with that address", async () => {
		const old = await registerUser();
		const res = await authed("post", "/api/auth/delete-user", old.token).send({
			password: old.password,
		});
		expect(res.status).toBe(200);
		expect(res.headers["set-cookie"].join()).toMatch(/protocool\.known-browser=; Max-Age=0/);
		const next = await registerUser({ email: old.email });
		for (let i = 0; i < 11; i++) await signIn(next.email, "wrong-password");
		const withOld = signIn(next.email, next.password).set("Cookie", old.token);
		expect((await withOld).status).toBe(429);
	});

	it("wrong passwords for the deletion of the account count too, apart from a stranger's", async () => {
		const user = await registerUser();
		for (let i = 0; i < 11; i++) await signIn(user.email, "wrong-password");
		const remove = (password) =>
			authed("post", "/api/auth/delete-user", user.token)
				.set("X-Forwarded-For", uniqueIp())
				.send({ password });
		for (let i = 0; i < 10; i++) expect((await remove("wrong-password")).status).toBe(400);
		expect((await remove(user.password)).status).toBe(429);
		await waitOver();
		expect((await remove(user.password)).status).toBe(200);
		expect(await failures().countDocuments()).toBe(0);
	});

	it.each([
		["no address", "junk", "wrong-password"],
		["a very long one", `${"a".repeat(300)}@example.test`, "wrong-password"],
		["no password", "a@example.test", undefined],
		["a password that is too long", "a@example.test", "x".repeat(129)],
	])("an attempt with %s leaves no record", async (_what, email, password) => {
		await signIn(email, password);
		expect(await failures().countDocuments()).toBe(0);
	});

	it("attempts at the same moment can't get past the limit", async () => {
		const user = await registerUser();
		const statuses = await Promise.all(
			Array.from({ length: 25 }, async () => (await signIn(user.email, "wrong-password")).status)
		);
		expect(statuses.filter((status) => status === 401)).toHaveLength(10);
		expect(statuses.filter((status) => status === 429)).toHaveLength(15);
	});

	it("counts an address without an account the same, and no other address; the address isn't stored", async () => {
		const user = await registerUser();
		for (let i = 0; i < 10; i++) await signIn("nobody@example.test", "wrong-password");
		expect((await signIn("nobody@example.test", "wrong-password")).status).toBe(429);
		expect((await signIn(user.email, user.password)).status).toBe(200);
		expect(JSON.stringify(await failures().find().toArray())).not.toContain("nobody");
	});
});

describe("#481: wrong passwords from one network", () => {
	const attempts = () => collection("networkAttempts");
	const MINUTE = 60_000;
	/** Lets the waits of both counts pass, and the 3 per 10 seconds of Better Auth. */
	const waitOver = async () => {
		for (const name of ["networkAttempts", "signInFailures"])
			await collection(name).updateMany({}, { $set: { nextAt: new Date(0) } });
		await collection("rateLimit").deleteMany({});
	};
	const fail = async (user, ip, count) => {
		for (let i = 0; i < count; i++) {
			await waitOver();
			expect((await signIn({ email: user.email, password: "wrong-password" }, ip)).status).toBe(
				401
			);
		}
		await collection("rateLimit").deleteMany({});
	};

	it("5 are free, 5 more have to wait a minute each, then the network is blocked for a day", async () => {
		const user = await registerUser();
		await attempts().deleteMany({});
		const ip = uniqueIp();
		const waits = [];
		for (let i = 0; i < 10; i++) {
			await fail(user, ip, 1);
			const { lastAt, nextAt } = await attempts().findOne();
			waits.push(Math.max(0, nextAt - lastAt) / MINUTE);
		}
		expect(waits).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 1, 24 * 60]);

		const refused = await signIn(user, ip);
		expect(refused.status).toBe(429);
		expect(refused.body.message).toMatch(/another network.*again in 24 hours\./);
		// Only that network, and only for this account
		await collection("signInFailures").deleteMany({});
		const other = await registerUser();
		expect((await signIn(other, ip)).status).toBe(200);
		expect((await signIn(user)).status).toBe(200);
	});

	it("a blocked network doesn't make the others wait, nor a browser that has signed in before", async () => {
		const user = await registerUser();
		const ip = uniqueIp();
		await fail(user, ip, 10);
		await collection("signInFailures").deleteMany({});
		for (let i = 0; i < 3; i++) expect((await signIn(user, ip)).status).toBe(429);
		expect(await collection("signInFailures").countDocuments()).toBe(0);
		await collection("rateLimit").deleteMany({});
		expect((await signIn(user, ip).set("Cookie", user.token)).status).toBe(200);
	});

	it("starts over after a right password, and a day after the last attempt", async () => {
		const user = await registerUser();
		await attempts().deleteMany({});
		const ip = uniqueIp();
		await fail(user, ip, 5);
		await waitOver();
		expect((await signIn(user, ip)).status).toBe(200);
		expect(await attempts().countDocuments()).toBe(0);

		await fail(user, ip, 10);
		const dayAgo = new Date(Date.now() - DAY);
		await attempts().updateMany({}, { $set: { lastAt: dayAgo, nextAt: new Date() } });
		await fail(user, ip, 1);
		expect(await attempts().find().toArray()).toMatchObject([{ count: 1 }]);
	});

	it("counts an IPv6 network, not each of its addresses", async () => {
		const user = await registerUser();
		await attempts().deleteMany({});
		await fail(user, "2001:db8:5:6::1", 1);
		await fail(user, "2001:db8:5:6:ffff::2", 1);
		await fail(user, "2001:db8:5:7::1", 1);
		const counts = (await attempts().find().toArray()).map(({ count }) => count);
		expect(counts.sort()).toEqual([1, 2]);
	});

	it("wrong passwords for an address without an account don't count against the account it gets", async () => {
		const [user, ip] = [{ email: "late@example.test", password: "secret-pw-1" }, uniqueIp()];
		await fail(user, ip, 5);
		expect((await signUp({ name: "A", ...user }, ip)).status).toBe(200);
		expect((await signIn(user, ip)).status).toBe(200);
	});

	it("stores neither the address nor the network, and forgets them after a day", async () => {
		const user = await registerUser();
		const ip = uniqueIp();
		await fail(user, ip, 1);
		const stored = JSON.stringify(await attempts().find().toArray());
		expect(stored).not.toContain(ip);
		expect(stored).not.toContain(user.email);
		const indexes = await attempts().indexes();
		expect(indexes).toContainEqual(
			expect.objectContaining({ key: { lastAt: 1 }, expireAfterSeconds: DAY / 1000 })
		);
	});
});

describe("#481: new accounts from one network or browser", () => {
	const attempts = () => collection("networkAttempts");
	let count = 0;
	const create = (ip, changes) =>
		signUp(
			{ name: "A", email: `new${++count}@example.test`, password: "secret-pw-1", ...changes },
			ip
		);
	const waitOver = async () => {
		await attempts().updateMany({}, { $set: { nextAt: new Date(0) } });
		await collection("rateLimit").deleteMany({});
	};

	it("3 are free from one network, then the waits grow to a day", async () => {
		const ip = uniqueIp();
		const waits = [];
		for (let i = 0; i < 7; i++) {
			await waitOver();
			expect((await create(ip)).status).toBe(200);
			// The browsers have records of their own: each of these is a new one, so they count 1
			const { lastAt, nextAt } = await attempts().findOne({}, { sort: { count: -1 } });
			waits.push(Math.max(0, nextAt - lastAt) / 60_000);
		}
		expect(waits).toEqual([0, 0, 1, 10, 60, 24 * 60, 24 * 60]);
		await collection("rateLimit").deleteMany({});
		const refused = await create(ip);
		expect(refused.status).toBe(429);
		expect(refused.body.message).toBe(
			"Too many accounts were created from this network. Please try again in 24 hours."
		);
		expect((await create()).status).toBe(200);
	});

	it("an address that is taken counts, and a form that is refused doesn't", async () => {
		const ip = uniqueIp();
		await create(ip, { password: "short" });
		await create(ip, { password: "password" });
		await create(ip, { email: "ann@example.test," });
		expect(await attempts().countDocuments()).toBe(0);
		await collection("rateLimit").deleteMany({});
		const { email } = await registerUser();
		await attempts().deleteMany({});
		for (let i = 0; i < 3; i++) expect((await create(ip, { email })).status).toBe(422);
		await collection("rateLimit").deleteMany({});
		expect((await create(ip)).status).toBe(429);
	});

	it("a browser is counted on every network", async () => {
		let cookie = "";
		for (let i = 0; i < 3; i++) {
			const res = await create().set("Cookie", cookie);
			expect(res.status).toBe(200);
			cookie = res.headers["set-cookie"]
				.find((c) => c.startsWith("protocool.sign-ups="))
				.split(";")[0];
		}
		const refused = await create().set("Cookie", cookie);
		expect(refused.status).toBe(429);
		expect(refused.body.message).toBe(
			"Too many accounts were created from this browser. Please try again in 1 minute."
		);
		await waitOver();
		expect((await create().set("Cookie", cookie)).status).toBe(200);
	});

	it("IPv6 counts per /64 network, and the machine itself (development) doesn't count", async () => {
		for (let i = 1; i <= 3; i++) expect((await create(`2001:db8:1:2::${i}`)).status).toBe(200);
		expect((await create("2001:db8:1:2:ffff::9")).status).toBe(429);
		expect((await create("2001:db8:1:3::1")).status).toBe(200);
		for (let i = 0; i < 5; i++) {
			await collection("rateLimit").deleteMany({});
			expect((await create("127.0.0.1")).status).toBe(200);
		}
	});

	it("free ones at the same moment are all accepted", async () => {
		for (let round = 0; round < 15; round++) {
			const ip = uniqueIp();
			const answers = await Promise.all([1, 2, 3].map(() => create(ip)));
			expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
		}
	});

	it("an account that is created stays, also when counting it for the browser fails", async () => {
		const real = mongoose.mongo.Collection.prototype.updateOne;
		let calls = 0;
		const spy = vi
			.spyOn(mongoose.mongo.Collection.prototype, "updateOne")
			.mockImplementation(function (...args) {
				if (this.collectionName === "networkAttempts" && ++calls === 2)
					return Promise.reject(new Error("boom"));
				return real.apply(this, args);
			});
		const res = await create();
		spy.mockRestore();
		expect(calls).toBe(2);
		expect(res.status).toBe(200);
		expect(cookieHeader(res)).toContain(SESSION_COOKIE);
	});

	it("requests at the same moment can't get past the limit", async () => {
		const ip = uniqueIp();
		await collection("rateLimit").deleteMany({});
		const statuses = [];
		// Better Auth's own limit lets 3 of them through, so another 3 follow
		for (let round = 0; round < 2; round++) {
			const answers = await Promise.all(Array.from({ length: 3 }, () => create(ip)));
			statuses.push(...answers.map(({ status }) => status));
			await collection("rateLimit").deleteMany({});
		}
		expect(statuses.filter((status) => status === 200)).toHaveLength(3);
	});
});

describe("GET /api/auth/get-session", () => {
	it("200 null without a cookie", async () => {
		const res = await getSession();
		expect(res.status).toBe(200);
		expect(res.body).toBeNull();
	});

	it("200 { session, user } with a valid cookie; the user has no password", async () => {
		const user = await registerUser({ name: "Ann" });
		const res = await getSession(user.token);
		expect(res.status).toBe(200);
		expect(res.body.user).toMatchObject({ id: user.id, name: "Ann", email: user.email });
		expect(res.body.session).toMatchObject({ userId: user.id });
		expect(JSON.stringify(res.body)).not.toContain(user.password);
	});

	it("200 null for a forged cookie and for a valid one with its signature changed", async () => {
		const user = await registerUser();
		const session = user.token.split("; ").find((c) => c.startsWith(`${SESSION_COOKIE}=`));
		const tampered = session.replace(/.(%3D)?$/, "X");
		expect(tampered).not.toBe(session);
		for (const cookie of [`${SESSION_COOKIE}=forged.value`, `${SESSION_COOKIE}=`, tampered]) {
			const res = await getSession(cookie);
			expect(res.status).toBe(200);
			expect(res.body).toBeNull();
		}
	});

	it("200 null for a signed cookie whose session was deleted from the database", async () => {
		const user = await registerUser();
		await collection("session").deleteMany({});
		expect((await getSession(user.token)).body).toBeNull();
	});
});

describe("POST /api/auth/sign-out", () => {
	it("200 { success: true }, clears the cookie, deletes the session; the old cookie no longer works", async () => {
		const user = await registerUser();
		const res = await authed("post", "/api/auth/sign-out", user.token).send({});
		expect(res.status).toBe(200);
		expect(res.body).toEqual({ success: true });
		const cleared = res.headers["set-cookie"].find((c) => c.startsWith(`${SESSION_COOKIE}=;`));
		expect(cleared).toMatch(/Max-Age=0/);

		expect(await collection("session").countDocuments()).toBe(0);
		expect((await getSession(user.token)).body).toBeNull();
		expect((await authed("post", "/api/sync", user.token).send({})).status).toBe(401);
	});

	it("ends only that session: another sign-in of the same user stays valid", async () => {
		const user = await registerUser();
		const other = cookieHeader(await signIn({ email: user.email, password: user.password }));
		await authed("post", "/api/auth/sign-out", user.token).send({});
		expect((await getSession(other)).body.user.id).toBe(user.id);
	});
});

describe("the session cookie", () => {
	it("is httpOnly, SameSite=Lax, Path=/ and not Secure when the app's origin is http", async () => {
		const res = await signUp({ name: "Ann", email: "ann@example.test", password: "secret-pw-1" });
		const [cookie, signUps, known, ...others] = res.headers["set-cookie"];
		expect(others).toEqual([]);
		expect(signUps).toMatch(
			/^protocool\.sign-ups=.*; Max-Age=86400; Path=\/api\/auth;.*HttpOnly; SameSite=Lax/
		);
		expect(known).toMatch(
			/^protocool\.known-browser=.*; Path=\/api\/auth;.*HttpOnly; SameSite=Lax/
		);
		expect(cookie.startsWith(`${SESSION_COOKIE}=`)).toBe(true);
		expect(cookie).toMatch(/; HttpOnly/);
		expect(cookie).toMatch(/; SameSite=Lax/);
		expect(cookie).toMatch(/; Path=\//);
		expect(cookie).not.toMatch(/; Secure/);
		expect(cookie).not.toMatch(/Domain=/);
	});

	it("is Secure, with the __Secure- prefix, when the app's origin is https (sign-up and sign-in)", async () => {
		const app = createApp({ appOrigin: "https://app.example" });
		const post = (path, body) =>
			request(app)
				.post(path)
				.set("Origin", "https://app.example")
				.set("X-Forwarded-For", uniqueIp())
				.send(body);
		const up = await post("/api/auth/sign-up/email", {
			name: "Ann",
			email: "ann@example.test",
			password: "secret-pw-1",
		});
		const inn = await post("/api/auth/sign-in/email", {
			email: "ann@example.test",
			password: "secret-pw-1",
		});
		for (const res of [up, inn]) {
			expect(res.status).toBe(200);
			const [cookie] = res.headers["set-cookie"];
			expect(cookie).toMatch(/^__Secure-better-auth\.session_token=/);
			expect(cookie).toMatch(/; HttpOnly/);
			expect(cookie).toMatch(/; Secure/);
			expect(cookie).toMatch(/; SameSite=Lax/);
			expect(cookie).toMatch(/; Path=\//);
		}
		// The https app reads its own cookie.
		const session = await request(app).get("/api/auth/get-session").set("Cookie", cookieHeader(up));
		expect(session.body.user.email).toBe("ann@example.test");
	});

	// https://github.com/Sebsterio/protocool/issues/36
	it("#36: expires: Max-Age 7 days, and the session's expiresAt is 7 days ahead", async () => {
		const before = Date.now();
		const res = await signUp({ name: "Ann", email: "ann@example.test", password: "secret-pw-1" });
		expect(res.headers["set-cookie"][0]).toMatch(/; Max-Age=604800(;|$)/);
		const stored = await collection("session").findOne({});
		const ahead = stored.expiresAt.getTime() - before;
		expect(ahead).toBeGreaterThan(7 * DAY - 60_000);
		expect(ahead).toBeLessThan(7 * DAY + 60_000);
		expect((await getSession(cookieHeader(res))).body.session.expiresAt).toBe(
			stored.expiresAt.toISOString()
		);
	});

	it("#223: a session keeps neither the client's IP address nor its user agent", async () => {
		const user = await registerUser();
		await api()
			.post("/api/auth/sign-in/email")
			.set("X-Forwarded-For", uniqueIp())
			.set("User-Agent", "TestBrowser/1.0")
			.send({ email: user.email, password: user.password });
		const sessions = await mongoose.connection.db.collection("session").find({}).toArray();
		expect(sessions).toHaveLength(2);
		for (const session of sessions) expect(session).toMatchObject({ ipAddress: "", userAgent: "" });
	});

	// https://github.com/Sebsterio/protocool/issues/36
	it("#36: an expired session is refused, by the API and by the private routes", async () => {
		const user = await registerUser();
		await collection("session").updateMany(
			{},
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		expect((await getSession(user.token)).body).toBeNull();
		const res = await authed("post", "/api/sync", user.token).send({});
		expect(res.status).toBe(401);
		expect(res.body).toEqual({ error: { code: "unauthorized", message: "Not signed in" } });
	});

	it("is refreshed while in use: a session in its last day gets a new expiry", async () => {
		const user = await registerUser();
		const nearEnd = new Date(Date.now() + DAY / 2);
		await collection("session").updateMany(
			{},
			{ $set: { expiresAt: nearEnd, updatedAt: new Date(Date.now() - 2 * DAY) } }
		);
		const res = await getSession(user.token);
		expect(res.status).toBe(200);
		const stored = await collection("session").findOne({});
		expect(stored.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * DAY);
	});
});

describe("a session in use by the sync only (#423)", () => {
	it("isn't renewed by a sync, which couldn't renew the cookie, but by the next lookup, cookie included", async () => {
		const user = await registerUser();
		const expiresAt = new Date(Date.now() + 5 * DAY);
		await collection("session").updateMany({}, { $set: { expiresAt } });

		const synced = await authed("post", "/api/sync", user.token).send({ cursor: 0, changes: [] });
		expect(synced.status).toBe(200);
		expect(synced.headers["set-cookie"]).toBeUndefined();
		expect((await collection("session").findOne({})).expiresAt).toEqual(expiresAt);

		const looked = await getSession(user.token);
		expect(looked.headers["set-cookie"]?.join()).toMatch(/session_token=.+Max-Age=604800/);
		const stored = await collection("session").findOne({});
		expect(stored.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * DAY);
	});
});

describe("the old token header", () => {
	it("x-auth-token no longer authenticates: even a session token sent that way is 401", async () => {
		const user = await registerUser();
		const sessionToken = decodeURIComponent(user.token.split("=")[1]).split(".")[0];
		for (const value of [user.token, sessionToken, "not-a-jwt"]) {
			const res = await api().post("/api/sync").set("x-auth-token", value).send({});
			expect(res.status).toBe(401);
			expect(res.body).toEqual({ error: { code: "unauthorized", message: "Not signed in" } });
		}
	});

	it("the JWT endpoints are gone", async () => {
		for (const [method, path] of [
			["get", "/api/auth"],
			["post", "/api/auth/register"],
			["post", "/api/auth/login"],
			["post", "/api/auth/delete"],
		]) {
			const res = await api()[method](path).send({});
			expect(res.status).toBe(404);
		}
	});
});

// Better Auth turns its own origin check off when NODE_ENV is "test" (which Vitest sets), so the in-process tests above
// can't see it. This starts the real server with NODE_ENV=development.
// server/auth.ts sets disableOriginCheck: false, so the check also runs here, where Vitest sets NODE_ENV=test
// (Better Auth's default would skip it).
describe("Better Auth's origin check (in-process, NODE_ENV=test)", () => {
	it("a cross-origin sign-in is refused with 403 and sets no cookie", async () => {
		const user = await registerUser();
		const res = await request(app)
			.post("/api/auth/sign-in/email")
			.set("Origin", "https://evil.example")
			.set("X-Forwarded-For", uniqueIp())
			.send({ email: user.email, password: user.password });
		expect(res.status).toBe(403);
		expect(res.body).toMatchObject({ code: "INVALID_ORIGIN" });
		expect(res.headers["set-cookie"]).toBeUndefined();
	});
});

describe("Better Auth's origin check (a real server, NODE_ENV=development)", () => {
	it("refuses a request from another origin, or without Origin, and keeps the session", async () => {
		const { base } = await startServer({
			database: "auth-origin",
			env: { NODE_ENV: "development" },
		});
		const appOrigin = process.env.APP_URL;
		const post = (path, origin, body = {}, cookie, account) =>
			fetch(`${base}${path}`, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					...(origin ? { origin } : {}),
					...(cookie ? { cookie } : {}),
					...(account ? { [ACCOUNT_HEADER]: account } : {}),
				},
				body: JSON.stringify(body),
			});
		const credentials = { email: "ann@example.test", password: "secret-pw-1" };

		const up = await post("/api/auth/sign-up/email", appOrigin, { name: "Ann", ...credentials });
		expect(up.status).toBe(200);
		const cookie = cookieHeader(up);
		const { id } = (await up.json()).user;

		for (const path of ["/api/auth/sign-up/email", "/api/auth/sign-in/email"]) {
			const other = await post(path, "https://evil.example", {
				name: "Eve",
				...credentials,
				email: "eve@example.test",
			});
			expect(other.status).toBe(403);
			expect(await other.json()).toMatchObject({ code: "INVALID_ORIGIN" });
		}
		const missing = await post("/api/auth/sign-in/email", undefined, credentials);
		expect(missing.status).toBe(403);
		expect(await missing.json()).toMatchObject({ code: "MISSING_OR_NULL_ORIGIN" });

		const evil = await post("/api/auth/sign-out", "https://evil.example", {}, cookie, id);
		expect(evil.status).toBe(403);
		const still = await fetch(`${base}/api/auth/get-session`, { headers: { cookie } });
		expect((await still.json()).user.email).toBe("ann@example.test");

		expect((await post("/api/auth/sign-out", appOrigin, {}, cookie, id)).status).toBe(200);
	}, 60_000);
});

// ADR 0024, "to verify in M4": Better Auth creates its MongoDB collections without its `migrate` command, and its ids
// are ObjectIds in the database and 24-character hex strings in its answers.
describe("Better Auth's collections and ids (a real server on an empty database)", () => {
	it("creates user, session, account, verification and rateLimit on first use; ids are ObjectIds stored, hex strings returned", async () => {
		const database = "auth-collections";
		const { base } = await startServer({ database, env: { NODE_ENV: "development" } });
		const db = mongoose.connection.getClient().db(database);
		const names = async () => (await db.listCollections().toArray()).map((c) => c.name);
		const ours = ["user", "session", "account", "verification", "rateLimit"];
		expect((await names()).filter((n) => ours.includes(n))).toEqual([]);

		const up = await fetch(`${base}/api/auth/sign-up/email`, {
			method: "POST",
			headers: { "content-type": "application/json", origin: process.env.APP_URL },
			body: JSON.stringify({ name: "Ann", email: "ann@example.test", password: "secret-pw-1" }),
		});
		expect(up.status).toBe(200);
		const { user } = await up.json();
		expect(await names()).toEqual(expect.arrayContaining(ours));

		expect(user.id).toMatch(/^[0-9a-f]{24}$/);
		const stored = await db.collection("user").findOne({});
		expect(stored._id).toBeInstanceOf(mongoose.Types.ObjectId);
		expect(String(stored._id)).toBe(user.id);
		// The references to it are ObjectIds too, so one id type runs through the data.
		expect((await db.collection("session").findOne({})).userId).toBeInstanceOf(
			mongoose.Types.ObjectId
		);
		expect((await db.collection("account").findOne({})).userId).toBeInstanceOf(
			mongoose.Types.ObjectId
		);
		await db.dropDatabase();
	}, 60_000);
});

describe("hardening headers (#36)", () => {
	// https://github.com/Sebsterio/protocool/issues/36 (fixed in M4 step 6)
	it("#36: CORS does not answer Access-Control-Allow-Origin: * for an arbitrary origin", async () => {
		const res = await api().get("/api/library").set("Origin", "https://evil.example");
		expect(res.headers["access-control-allow-origin"]).toBeUndefined();
	});

	// https://github.com/Sebsterio/protocool/issues/36 (fixed in M4 step 6)
	it("#36: responses carry X-Content-Type-Options: nosniff", async () => {
		const res = await api().get("/api/library");
		expect(res.headers["x-content-type-options"]).toBe("nosniff");
	});

	it("Better Auth's own answers carry the security headers and no CORS header too", async () => {
		const res = await api().get("/api/auth/get-session").set("Origin", "https://evil.example");
		expect(res.headers["x-content-type-options"]).toBe("nosniff");
		expect(res.headers["content-security-policy"]).toBeDefined();
		expect(res.headers["access-control-allow-origin"]).toBeUndefined();
	});
});
