import { deleteAccount, getSession, signIn, signOut, signUp } from "@/api/auth";
import { ApiError, isApiError } from "@/api/call";
import { ACCOUNT_HEADER } from "@app/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

// fetch stub; Better Auth's client calls the global fetch. Calls are read back as {path, method, body}.
const stub = (response) => {
	const fn = vi.fn(() => Promise.resolve(response));
	vi.stubGlobal("fetch", fn);
	return fn;
};
const sent = (fn) =>
	fn.mock.calls.map(([input, init]) => {
		const req = input instanceof Request ? input : null;
		const url = new URL(req ? req.url : String(input), "http://localhost");
		return { path: url.pathname, method: req?.method ?? init?.method, init, req };
	});
const bodyOf = async (call) =>
	call.req ? await call.req.clone().json() : JSON.parse(call.init.body);

afterEach(() => vi.unstubAllGlobals());

const session = { user: { id: "u1", name: "Ann", email: "a@b.co" }, session: { id: "s1" } };

describe("auth wrapper", () => {
	it("signUp posts name, email and password to /api/auth/sign-up/email and returns { id, name }", async () => {
		const fn = stub(Response.json(session));
		const user = await signUp({
			name: "Ann",
			email: "a@b.co",
			password: "password1",
			newPassword: "",
		});
		expect(user).toEqual({ id: "u1", name: "Ann" });
		const [req] = sent(fn);
		expect(req.path).toBe("/api/auth/sign-up/email");
		expect(req.method).toBe("POST");
		expect(await bodyOf(req)).toEqual({ name: "Ann", email: "a@b.co", password: "password1" });
	});

	it("signIn posts email and password to /api/auth/sign-in/email and returns { id, name }", async () => {
		const fn = stub(Response.json(session));
		expect(await signIn({ email: "a@b.co", password: "password1" })).toEqual({
			id: "u1",
			name: "Ann",
		});
		const [req] = sent(fn);
		expect(req.path).toBe("/api/auth/sign-in/email");
		expect(await bodyOf(req)).toMatchObject({ email: "a@b.co", password: "password1" });
	});

	it("signOut posts to /api/auth/sign-out", async () => {
		const fn = stub(Response.json({ success: true }));
		await signOut("u1");
		const [req] = sent(fn);
		expect(req.path).toBe("/api/auth/sign-out");
		expect(req.method).toBe("POST");
	});

	it("getSession returns { id, name } for a session", async () => {
		const fn = stub(Response.json(session));
		expect(await getSession()).toEqual({ id: "u1", name: "Ann" });
		const [req] = sent(fn);
		expect(req.path).toBe("/api/auth/get-session");
		expect(req.method).toBe("GET");
	});

	it("getSession returns null when there is no session", async () => {
		stub(new Response("null", { status: 200, headers: { "Content-Type": "application/json" } }));
		expect(await getSession()).toBeNull();
	});

	it("deleteAccount posts the password to /api/auth/delete-user", async () => {
		const fn = stub(Response.json({ success: true }));
		await deleteAccount("pw", "u1");
		const [req] = sent(fn);
		expect(req.path).toBe("/api/auth/delete-user");
		expect(req.method).toBe("POST");
		expect(await bodyOf(req)).toEqual({ password: "pw" });
	});

	it("#222: signing out and deleting name the account they are meant for", async () => {
		const fn = vi.fn(() => Promise.resolve(Response.json({ success: true })));
		vi.stubGlobal("fetch", fn);
		await signOut("u1");
		await deleteAccount("pw", "u1");
		const named = sent(fn).map(({ req, init }) =>
			(req ? req.headers : new Headers(init?.headers)).get(ACCOUNT_HEADER)
		);
		expect(named).toEqual(["u1", "u1"]);
	});

	it("never sends an x-auth-token header", async () => {
		const fn = stub(Response.json(session));
		await signIn({ email: "a@b.co", password: "password1" });
		const [req] = sent(fn);
		const headers = req.req ? req.req.headers : new Headers(req.init?.headers);
		expect(headers.get("x-auth-token")).toBeNull();
	});

	it("turns Better Auth's { code, message } error into an ApiError with the contract's body shape", async () => {
		stub(
			Response.json(
				{ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" },
				{ status: 401 }
			)
		);
		const err = await signIn({ email: "a@b.co", password: "wrongpass1" }).catch((e) => e);
		expect(err).toBeInstanceOf(ApiError);
		expect(isApiError(err)).toBe(true);
		expect(err.status).toBe(401);
		expect(err.body).toEqual({
			error: { code: "unauthorized", message: "Invalid email or password" },
		});
		expect(err.message).toBe("Invalid email or password");
	});

	it("maps a 429 to too_many_requests and a 400 to bad_request", async () => {
		stub(Response.json({ message: "Too many requests" }, { status: 429 }));
		const limited = await signUp({ name: "A", email: "a@b.co", password: "password1" }).catch(
			(e) => e
		);
		expect(limited.body.error.code).toBe("too_many_requests");

		stub(Response.json({ code: "INVALID_PASSWORD", message: "Invalid password" }, { status: 400 }));
		const bad = await deleteAccount("x", "u1").catch((e) => e);
		expect(bad.status).toBe(400);
		expect(bad.body.error).toEqual({ code: "bad_request", message: "Invalid password" });
	});

	it("falls back to a generic message when the error has none", async () => {
		stub(new Response("", { status: 500 }));
		const err = await getSession().catch((e) => e);
		expect(isApiError(err)).toBe(true);
		expect(err.status).toBe(500);
		expect(err.body.error.code).toBe("internal");
		expect(typeof err.message).toBe("string");
	});
});
