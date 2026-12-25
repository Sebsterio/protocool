// A request names the account it is meant for (ACCOUNT_HEADER, #222): a browser sends whatever session cookie it holds
// now, so a stale tab's request can arrive with another account's session. The server refuses it and changes nothing.
import { ACCOUNT_HEADER } from "@app/shared";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, authed, mongoose, registerUser, uniqueIp, useDatabase } from "./helpers.js";
import { LIBRARY, SYNC, protocolChange, publishBody, stampAt } from "./sync-helpers.js";

useDatabase();

const SIGN_OUT = "/api/auth/sign-out";
const DELETE = "/api/auth/delete-user";
const count = (name) => mongoose.connection.db.collection(name).countDocuments();
const sessionOf = async (user) =>
	(await api().get("/api/auth/get-session").set("Cookie", user.token)).body;

// The tab belongs to `ann`; the browser's session is `bob`'s by now
let ann;
let bob;
beforeEach(async () => {
	ann = await registerUser();
	bob = await registerUser();
});

const requests = [
	["a push", SYNC, () => ({ cursor: 0, changes: [protocolChange(randomUUID(), stampAt(1))] })],
	["a pull", SYNC, () => ({ cursor: 0, changes: [] })],
	["publishing", LIBRARY, () => publishBody()],
	["signing out", SIGN_OUT, () => ({})],
	[
		"a new password",
		"/api/auth/change-password",
		() => ({
			currentPassword: bob.password,
			newPassword: "another-pw-2",
			revokeOtherSessions: true,
		}),
	],
	["logging out elsewhere", "/api/auth/revoke-other-sessions", () => ({})],
	["deleting the account", DELETE, () => ({ password: bob.password })],
];
/** Sends one of them with bob's session; `account` is the account it names (null: none). */
const send = (path, body, account) =>
	authed("post", path, bob.token, account).set("X-Forwarded-For", uniqueIp()).send(body);

/** Nothing was written and bob is still signed in, with an account. */
const expectUntouched = async () => {
	expect(await count("protocols")).toBe(0);
	expect(await count("syncCounters")).toBe(0);
	expect(await count("publicProtocols")).toBe(0);
	expect(await count("user")).toBe(2);
	expect((await sessionOf(bob)).user.id).toBe(bob.id);
	expect((await sessionOf(ann)).user.id).toBe(ann.id);
};

describe("a request meant for another account than the session's", () => {
	it.each(requests)("#222: %s is refused with 409 and changes nothing", async (_, path, body) => {
		const res = await send(path, body(), ann.id);
		expect(res.status).toBe(409);
		const { message } = res.body.error ?? res.body;
		expect(message).toBe("This browser is signed in to another account now");
		// The refusal says nothing about whose session it is
		expect(JSON.stringify(res.body)).not.toContain(bob.id);
		await expectUntouched();
	});

	it.each(requests)("#222: %s that names no account is refused with 400", async (_, path, body) => {
		const res = await send(path, body(), null);
		expect(res.status).toBe(400);
		expect((res.body.error ?? res.body).message).toContain(ACCOUNT_HEADER);
		await expectUntouched();
	});

	it("#222: the account is compared before the body is looked at", async () => {
		const res = await send(SYNC, { nonsense: true }, ann.id);
		expect(res.status).toBe(409);
	});
});

describe("when the check itself can't be made", () => {
	it.each([
		["signing out", SIGN_OUT],
		["deleting the account", DELETE],
	])("#222: %s fails instead of skipping it", async (_, path) => {
		// Better Auth reads the session with an aggregation (its user is joined) or a findOne
		const db = mongoose.connection.getClient().db(mongoose.connection.name);
		const proto = Object.getPrototypeOf(db.collection("session"));
		let failed = false;
		const spies = ["findOne", "aggregate", "find"].map((name) => {
			const original = proto[name];
			return vi.spyOn(proto, name).mockImplementation(function (...args) {
				if (this.collectionName !== "session" || failed) return original.apply(this, args);
				failed = true; // the first lookup only: the ones after it work again
				throw new Error("boom: database down");
			});
		});
		let res;
		try {
			res = await send(path, { password: bob.password }, ann.id);
		} finally {
			for (const spy of spies) spy.mockRestore();
		}
		expect(failed).toBe(true);
		expect(res.status).toBe(500);
		await expectUntouched();
	});
});

describe("a request that names its session's own account", () => {
	it.each(requests)("#222: %s goes through", async (_, path, body) => {
		const res = await send(path, body(), bob.id);
		expect(res.status).toBe(path === LIBRARY ? 201 : 200);
	});

	it("#222: the header alone signs nobody in", async () => {
		const res = await api().post(SYNC).set(ACCOUNT_HEADER, bob.id).send({ cursor: 0, changes: [] });
		expect(res.status).toBe(401);
	});

	it("#222: signing out without a session still answers 200", async () => {
		const res = await api().post(SIGN_OUT).send({});
		expect(res.status).toBe(200);
	});
});
