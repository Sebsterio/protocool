// A new password, and logging out on all other devices (#423, B2-02): POST /api/auth/change-password and
// /api/auth/revoke-other-sessions. That both need the account's name in the request: account-binding.test.js.
import { afterEach, describe, expect, it, vi } from "vitest";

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

	// `hold`: the sign-in has checked the old password, and its next step waits for the change
	const signInDuringChange = async (hold) => {
		const user = await registerUser();
		const changed = Promise.withResolvers();
		const reached = hold(changed.promise);
		const signingIn = signIn(user.email, user.password).then((res) => res);
		await reached;
		const res = await change(user);
		expect(res.status).toBe(200);
		changed.resolve();
		return { user, changed: res, signedIn: await signingIn };
	};
	/** Lets the driver's first `method` on the collection `name` that `matches` wait for `until`, before or after it ran. */
	const holdBack = (name, method, when, until) => {
		const reached = Promise.withResolvers();
		const proto = Object.getPrototypeOf(mongoose.connection.db.collection(name));
		const original = proto[method];
		let isHeld = false;
		vi.spyOn(proto, method).mockImplementation(async function (...args) {
			if (isHeld || this.collectionName !== name) return original.apply(this, args);
			isHeld = true;
			if (when === "after") {
				const result = await original.apply(this, args);
				reached.resolve();
				await until;
				return result;
			}
			reached.resolve();
			await until;
			return original.apply(this, args);
		});
		return reached.promise;
	};
	afterEach(() => vi.restoreAllMocks());

	it.each([
		["stores its session after the change", "before"],
		["stored its session before the change", "after"],
	])("#423: a sign-in with the old password that %s gets no session", async (_what, when) => {
		const { user, changed, signedIn } = await signInDuringChange((until) =>
			holdBack("session", "insertOne", when, until)
		);
		expect(signedIn.status).toBe(401);
		expect(signedIn.headers["set-cookie"]?.join() ?? "").not.toContain("session_token=");
		expect(await mongoose.connection.collection("session").countDocuments()).toBe(1);
		expect(await syncStatus(user, cookieHeader(changed))).toBe(200);
	});

	it("#423: a sign-in that the change overtakes later still doesn't make a known browser", async () => {
		// Its session has passed the check on the password; forgetting its attempts is what comes next
		const { changed, signedIn } = await signInDuringChange((until) =>
			holdBack("signInFailures", "deleteMany", "before", until)
		);
		const known = (res) =>
			(res.headers["set-cookie"] ?? []).some((c) => c.startsWith("protocool.known-browser="));
		expect(known(changed)).toBe(true);
		expect(known(signedIn)).toBe(false);
	});

	it("#423: a sign-in that ends while the change is being stored loses its session", async () => {
		const user = await registerUser();
		const stored = Promise.withResolvers();
		// The first session that is stored is the change's own, in its transaction
		const reached = holdBack("session", "insertOne", "after", stored.promise);
		const changing = change(user).then((res) => res);
		await reached;
		const signedIn = await signIn(user.email, user.password);
		expect(signedIn.status).toBe(200);
		stored.resolve();
		const changed = await changing;
		expect(changed.status).toBe(200);
		expect(await syncStatus(user, cookieHeader(signedIn))).toBe(401);
		expect(await syncStatus(user, cookieHeader(changed))).toBe(200);
	});

	it("#423: a browser that signed in with the old password isn't a known one any more", async () => {
		const user = await registerUser();
		const res = await change(user);
		const attempt = (password, cookie) => signIn(user.email, password).set("Cookie", cookie);
		for (let i = 0; i < 10; i++)
			expect((await attempt("wrong-password", user.token)).status).toBe(401);
		expect((await attempt(NEW_PASSWORD, user.token)).status).toBe(429);
		expect((await attempt(NEW_PASSWORD, cookieHeader(res))).status).toBe(200);
	});

	it("#423: a session that is due for renewal goes on as the new one", async () => {
		const user = await registerUser();
		const soon = new Date(Date.now() + 24 * 60 * 60_000);
		await mongoose.connection.collection("session").updateMany({}, { $set: { expiresAt: soon } });
		const res = await change(user);
		const cookies = res.headers["set-cookie"].filter((c) => c.includes("session_token="));
		// A browser keeps the last one
		expect(await syncStatus(user, cookies.at(-1).split(";")[0])).toBe(200);
	});

	it("#423: new passwords that are refused unseen don't count as attempts", async () => {
		const user = await registerUser();
		for (let i = 0; i < 11; i++)
			expect((await change(user, { newPassword: "short" })).status).toBe(400);
		expect((await change(user)).status).toBe(200);
	});

	it.each([
		["the wrong old password", { currentPassword: "wrong-password" }, /Invalid password/],
		["a new one that is too short", { newPassword: "short" }, /too short/],
		["a new one that is too long", { newPassword: "ab1".repeat(43) }, /too long/],
		[
			"the other sessions kept",
			{ revokeOtherSessions: undefined },
			/revokeOtherSessions must be true/,
		],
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

	it("#423: also ends one that comes after more than a hundred expired ones", async () => {
		const user = await registerUser();
		const sessions = mongoose.connection.collection("session");
		const { _id, ...own } = await sessions.findOne();
		const expired = { ...own, expiresAt: new Date(0) };
		await sessions.insertMany(
			Array.from({ length: 120 }, (_, i) => ({ ...expired, token: `expired-${i}` }))
		);
		const other = cookieHeader(await signIn(user.email, user.password));
		expect(
			(await authed("post", "/api/auth/revoke-other-sessions", user.token).send({})).status
		).toBe(200);
		expect(await syncStatus(user, other)).toBe(401);
		expect(await sessions.countDocuments()).toBe(1);
	});

	it("#423: 401 without a session", async () => {
		expect((await api().post("/api/auth/revoke-other-sessions").send({})).status).toBe(401);
	});
});
