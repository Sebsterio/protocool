// A new password, and logging out on all other devices (#423, B2-02): POST /api/auth/change-password and
// /api/auth/revoke-other-sessions. That both need the account's name in the request: account-binding.test.js.
import { describe, expect, it } from "vitest";

import {
	api,
	authed,
	cookieHeader,
	mongoose,
	registerUser,
	uniqueIp,
	useDatabase,
} from "./helpers.js";
import { SYNC } from "./sync-helpers.js";

useDatabase();

const NEW_PASSWORD = "another-pw-2";
const failures = () => mongoose.connection.collection("signInFailures");
const signIn = (email, password) =>
	api()
		.post("/api/auth/sign-in/email")
		.set("X-Forwarded-For", uniqueIp())
		.send({ email, password });
const change = (user, body, token = user.token) =>
	authed("post", "/api/auth/change-password", token, user.id)
		.set("X-Forwarded-For", uniqueIp())
		.send({
			currentPassword: user.password,
			newPassword: NEW_PASSWORD,
			revokeOtherSessions: true,
			...body,
		});
const syncStatus = async (user, token) =>
	(await authed("post", SYNC, token, user.id).send({ cursor: 0, changes: [] })).status;

/** The user with a second session, as on another device. */
const withTwoSessions = async () => {
	const user = await registerUser();
	const other = cookieHeader(await signIn(user.email, user.password));
	expect(await syncStatus(user, other)).toBe(200);
	return { user, other };
};

describe("POST /api/auth/change-password", () => {
	it("#423: sets the password, ends every other session, and goes on with a new one here", async () => {
		const { user, other } = await withTwoSessions();
		const res = await change(user);
		expect(res.status).toBe(200);
		expect(await syncStatus(user, cookieHeader(res))).toBe(200);
		expect(await syncStatus(user, other)).toBe(401);
		expect(await syncStatus(user, user.token)).toBe(401); // also the old cookie of this browser
		expect((await signIn(user.email, user.password)).status).toBe(401);
		expect((await signIn(user.email, NEW_PASSWORD)).status).toBe(200);
	});

	it.each([
		["the wrong old password", { currentPassword: "wrong-password" }, /Invalid password/],
		["a new one that is too short", { newPassword: "short" }, /too short/],
		["a new one that is too long", { newPassword: "ab1".repeat(43) }, /too long/],
		["a common new one", { newPassword: "Password123" }, /too easy to guess/],
	])("#423: 400 for %s; nothing changes", async (_what, body, message) => {
		const { user, other } = await withTwoSessions();
		const res = await change(user, body);
		expect(res.status).toBe(400);
		expect(res.body.message).toMatch(message);
		expect(res.headers["set-cookie"]).toBeUndefined();
		expect(await syncStatus(user, other)).toBe(200);
		expect((await signIn(user.email, user.password)).status).toBe(200);
	});

	it("#423: 400 for the email address as the new password", async () => {
		const user = await registerUser();
		const res = await change(user, { newPassword: user.email.toUpperCase() });
		expect(res.status).toBe(400);
		expect(res.body.message).toMatch(/too easy to guess/);
	});

	it("#423: 401 without a session", async () => {
		const user = await registerUser();
		const res = await api()
			.post("/api/auth/change-password")
			.set("X-Forwarded-For", uniqueIp())
			.send({ currentPassword: user.password, newPassword: NEW_PASSWORD });
		expect(res.status).toBe(401);
		expect((await signIn(user.email, user.password)).status).toBe(200);
	});

	it("#423: wrong old passwords count with those for the deletion, and a right one ends the count", async () => {
		const user = await registerUser();
		for (let i = 0; i < 10; i++)
			expect((await change(user, { currentPassword: "wrong-password" })).status).toBe(400);
		expect((await change(user)).status).toBe(429);
		const removal = authed("post", "/api/auth/delete-user", user.token)
			.set("X-Forwarded-For", uniqueIp())
			.send({ password: user.password });
		expect((await removal).status).toBe(429);

		await failures().updateMany({}, { $set: { nextAt: new Date(0) } });
		expect((await change(user)).status).toBe(200);
		expect(await failures().countDocuments()).toBe(0);
	});

	it("#423: is limited to 3 in 10 seconds per IP address, like the sign-in", async () => {
		const user = await registerUser();
		const ip = uniqueIp();
		const statuses = [];
		for (let i = 0; i < 4; i++)
			statuses.push(
				(await change(user, { currentPassword: "wrong-password" }).set("X-Forwarded-For", ip))
					.status
			);
		expect(statuses).toEqual([400, 400, 400, 429]);
	});
});

describe("POST /api/auth/revoke-other-sessions", () => {
	it("#423: ends the user's other sessions, not this one and not another user's", async () => {
		const { user, other } = await withTwoSessions();
		const stranger = await registerUser();
		const res = await authed("post", "/api/auth/revoke-other-sessions", user.token).send({});
		expect(res.status).toBe(200);
		expect(await syncStatus(user, user.token)).toBe(200);
		expect(await syncStatus(user, other)).toBe(401);
		expect(await syncStatus(stranger, stranger.token)).toBe(200);
	});

	it("#423: 401 without a session", async () => {
		expect((await api().post("/api/auth/revoke-other-sessions").send({})).status).toBe(401);
	});
});
