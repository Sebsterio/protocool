// #38: a failing route handler used to take the whole server down. This runs the real server/server.ts in a child process,
// the way production does.
import { describe, expect, it } from "vitest";

import { startServer, useChildServer } from "./child-server.js";
import { cookieHeader } from "./cookies.js";

useChildServer();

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
	return fetch(`${base}/api/sync`, {
		method: "POST",
		headers: { "content-type": "application/json", origin: process.env.APP_URL, cookie },
		body: JSON.stringify({}),
		signal: AbortSignal.timeout(10_000),
	});
}

describe("POST /api/sync with an empty body", () => {
	// https://github.com/Sebsterio/workout-optimizer/issues/38 (fixed in M4 step 6; this used to crash the process)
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
		// The crash of #38 came right after the answer, so the answered request is no proof: nothing in the process
		// says that it has survived, so this waits a bounded time for an exit (time is the only signal here).
		expect(
			await Promise.race([exited, new Promise((r) => setTimeout(() => r("running"), 200))])
		).toBe("running");
	}, 60_000);
});

describe("before MongoDB has connected", () => {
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
		// A crash right after the last answer ends the process before it can answer another request: this one
		// has to reach it, so the exit (or a refused connection) shows before the check below.
		const last = await fetch(`${base}/api/auth/get-session`, {
			signal: AbortSignal.timeout(10_000),
		});
		expect(last.status).toBe(503);
		expect(await Promise.race([exited, "running"])).toBe("running");
	}, 60_000);
});
