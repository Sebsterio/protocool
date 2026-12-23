// #38: a failing route handler used to take the whole server down. This runs the real server/server.ts in a child process,
// the way production does.
import { ACCOUNT_HEADER } from "@app/shared";
import { describe, expect, it } from "vitest";

import { startServer, useChildServer } from "./child-server.js";
import { cookieHeader } from "./cookies.js";

useChildServer();

/**
 * Resolves "running" when the process has not exited within 200 ms. A crash can follow an answer, and nothing in the
 * process shows that it didn't happen: only time does, so this waits a bounded time for an exit.
 */
const stillRunning = (exited) =>
	Promise.race([exited, new Promise((resolve) => setTimeout(() => resolve("running"), 200))]);

/** Signs up through Better Auth and sends the request that used to crash the server: an empty body (it used to be a protocol with no name or targets). */
async function sendBadSync(base) {
	const email = `crash-${Date.now()}@example.test`;
	const reg = await fetch(`${base}/api/auth/sign-up/email`, {
		method: "POST",
		headers: { "content-type": "application/json", origin: process.env.APP_URL },
		body: JSON.stringify({ name: "Crash", email, password: "password-crash" }),
	});
	expect(reg.status).toBe(200);
	const cookie = cookieHeader(reg);
	const { user } = await reg.json();
	return fetch(`${base}/api/sync`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			origin: process.env.APP_URL,
			cookie,
			[ACCOUNT_HEADER]: user.id,
		},
		body: JSON.stringify({}),
		signal: AbortSignal.timeout(10_000),
	});
}

describe("POST /api/sync with an empty body", () => {
	// https://github.com/Sebsterio/protocool/issues/38 (fixed in M4 step 6; this used to crash the process)
	it("#38: answers a JSON 400 without internals and the server stays up", async () => {
		// A failure to start the server throws here and fails the test.
		const { base, exited } = await startServer({ database: "crash-test" });
		const res = await sendBadSync(base);
		expect(res.status).toBe(400);
		const body = await res.json();
		expect(body).toEqual({
			error: {
				code: "bad_request",
				message: "Invalid fields: changes, cursor",
				fields: ["changes", "cursor"],
			},
		});
		const after = await fetch(`${base}/api/library`, { signal: AbortSignal.timeout(5_000) });
		expect(after.status).toBe(200);
		expect(await after.json()).toEqual([]);
		expect(await stillRunning(exited)).toBe("running");
	}, 60_000);
});

describe("before MongoDB has connected", () => {
	it("#134: when the first connection fails, the server logs it and exits with an error", async () => {
		const { exited, output } = await startServer({
			database: "crash-no-db",
			// Long enough for the server to listen first
			env: { MONGO_URI: "mongodb://127.0.0.1:1/crash-no-db?serverSelectionTimeoutMS=3000" },
			waitForDatabase: false,
		});
		expect(await exited).toEqual({ code: 1, signal: null });
		expect(output()).toContain("MongoDB connection failed");
	}, 60_000);

	it.each([
		["missing", "", "MONGO_URI is required"],
		["not a MongoDB address", "ann:my-password@db.example", "MONGO_URI must start with"],
	])(
		"#134: a MONGO_URI that is %s stops the server with an error that names it, not its value",
		async (_, uri, message) => {
			const failure = await startServer({ database: "unused", env: { MONGO_URI: uri } }).catch(
				String
			);
			expect(failure).toContain("server exited early");
			expect(failure).toContain(message);
			expect(failure).not.toContain("my-password");
		},
		60_000
	);

	// Final M4 review: Better Auth is built on first use and needs the connection. A sign-in with a body used to throw
	// inside the body parser's callback, outside Express, and end the process.
	it("a sign-in with a body answers a JSON 503 and the server stays up", async () => {
		// Nothing listens on port 1: the connection never succeeds while the test runs.
		const { base, exited } = await startServer({
			database: "crash-no-db",
			env: { MONGO_URI: "mongodb://127.0.0.1:1/crash-no-db?serverSelectionTimeoutMS=30000" },
			waitForDatabase: false,
		});
		const signIn = (body) =>
			fetch(`${base}/api/auth/sign-in/email`, {
				method: "POST",
				headers: { "content-type": "application/json", origin: process.env.APP_URL },
				body,
				signal: AbortSignal.timeout(10_000),
			});
		const res = await signIn(JSON.stringify({ email: "a@example.test", password: "password-123" }));
		expect(res.status).toBe(503);
		expect(await res.json()).toEqual({
			error: { code: "unavailable", message: "Database unavailable" },
		});
		// Twice, and a body-less request too: none of them ends the process.
		expect(
			(await signIn(JSON.stringify({ email: "b@example.test", password: "password-123" }))).status
		).toBe(503);
		const session = await fetch(`${base}/api/auth/get-session`, {
			signal: AbortSignal.timeout(10_000),
		});
		expect(session.status).toBe(503);
		expect(await stillRunning(exited)).toBe("running");
	}, 60_000);
});
