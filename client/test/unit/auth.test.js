import {
	KEEP_SESSION_MS,
	changePassword,
	deleteAccount,
	getSession,
	keepSession,
	signIn,
	signOut,
	signOutElsewhere,
	signUp,
} from "@/api/auth";
import { ApiError, isApiError } from "@/api/call";
import { ACCOUNT_HEADER } from "@app/shared";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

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

	it("#423: keepSession looks the session up when the last answer is 12 hours old, and never rejects", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		onTestFinished(() => void vi.useRealTimers());
		const fn = stub(Response.json(session));
		await getSession();
		vi.setSystemTime(Date.now() + KEEP_SESSION_MS - 1);
		await keepSession();
		expect(fn).toHaveBeenCalledTimes(1);

		vi.setSystemTime(Date.now() + 1);
		fn.mockRejectedValueOnce(new TypeError("offline"));
		await keepSession();
		expect(fn).toHaveBeenCalledTimes(2);
		fn.mockResolvedValue(Response.json(session));
		await keepSession(); // the last one had no answer
		expect(fn).toHaveBeenCalledTimes(3);
		await keepSession();
		expect(fn).toHaveBeenCalledTimes(3);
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

	describe("#345: a session lookup during a sign-in", () => {
		// Requests stay out until the test answers them, or their signal aborts them
		const holdRequests = () => {
			const requests = [];
			vi.stubGlobal(
				"fetch",
				vi.fn(
					(input, init) =>
						new Promise((resolve, reject) => {
							const signal = init?.signal ?? input.signal;
							const url = new URL(input instanceof Request ? input.url : input, "http://localhost");
							const request = { path: url.pathname, answer: resolve, signal };
							requests.push(request);
							signal?.addEventListener("abort", () => reject(signal.reason));
						})
				)
			);
			return requests;
		};
		const paths = (requests) => requests.map(({ path }) => path.replace("/api/auth/", ""));
		const credentials = { email: "a@b.co", password: "password1" };

		it.each([
			["sign-in", "sign-in/email", () => signIn(credentials)],
			["sign-up", "sign-up/email", () => signUp({ name: "Ann", ...credentials })],
		])("a %s aborts one that is out, and it is made again afterwards", async (_, path, start) => {
			const requests = holdRequests();
			const lookup = getSession();
			await vi.waitFor(() => expect(paths(requests)).toEqual(["get-session"]));
			const started = start();
			await vi.waitFor(() => expect(paths(requests)).toEqual(["get-session", path]));
			expect(requests[0].signal.aborted).toBe(true);

			requests[1].answer(Response.json(session));
			await started;
			await vi.waitFor(() => expect(paths(requests)).toEqual(["get-session", path, "get-session"]));
			requests[2].answer(Response.json(session));
			expect(await lookup).toEqual({ id: "u1", name: "Ann" });
		});

		it("one that starts meanwhile waits, also for a sign-in that fails", async () => {
			const requests = holdRequests();
			const started = signIn(credentials).catch((error) => error);
			const lookup = getSession();
			await vi.waitFor(() => expect(paths(requests)).toEqual(["sign-in/email"]));
			await new Promise((resolve) => setTimeout(resolve, 20));
			expect(paths(requests)).toEqual(["sign-in/email"]);

			requests[0].answer(Response.json({ message: "Wrong password" }, { status: 401 }));
			expect((await started).status).toBe(401);
			await vi.waitFor(() => expect(paths(requests)).toEqual(["sign-in/email", "get-session"]));
			requests[1].answer(Response.json(null));
			expect(await lookup).toBeNull();
		});

		it("one that starts meanwhile waits 30 seconds for a sign-in that hangs, and is made again if it succeeds", async () => {
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			onTestFinished(() => void vi.useRealTimers());
			const requests = holdRequests();
			const started = signIn(credentials);
			const lookup = getSession();
			await vi.advanceTimersByTimeAsync(29_900);
			expect(paths(requests)).toEqual(["sign-in/email"]);
			await vi.advanceTimersByTimeAsync(200);
			expect(paths(requests)).toEqual(["sign-in/email", "get-session"]);

			requests[0].answer(Response.json(session));
			await started;
			await vi.advanceTimersByTimeAsync(0);
			expect(requests[1].signal.aborted).toBe(true);
			expect(paths(requests)).toEqual(["sign-in/email", "get-session", "get-session"]);
			requests[2].answer(Response.json(session));
			expect(await lookup).toEqual({ id: "u1", name: "Ann" });
		});
	});

	it("never sends an x-auth-token header", async () => {
		const fn = stub(Response.json(session));
		await signIn({ email: "a@b.co", password: "password1" });
		const [req] = sent(fn);
		const headers = req.req ? req.req.headers : new Headers(req.init?.headers);
		expect(headers.get("x-auth-token")).toBeNull();
	});

	it("#423: an error of our own server keeps its message", async () => {
		const error = { code: "unavailable", message: "The server took too long to answer." };
		stub(Response.json({ error }, { status: 503 }));
		await expect(signIn({ email: "a@b.co", password: "password1" })).rejects.toThrow(error.message);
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

describe("requests for the account", () => {
	it.each([
		["sign-out", () => signOut("u1")],
		["delete-user", () => deleteAccount("pw", "u1")],
		["change-password", () => changePassword({ password: "a", newPassword: "b" }, "u1")],
		["revoke-other-sessions", () => signOutElsewhere("u1")],
	])("#423: %s ends after 30 seconds without an answer", async (_path, send) => {
		const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
		await expect(send()).rejects.toThrow();
		expect(timeout).toHaveBeenCalledWith(30_000);
		timeout.mockRestore();
	});
});
