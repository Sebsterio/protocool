// Confirming an email address, and setting a new password with a link (#468, ADR 0024). The app under test has a sender
// that keeps the emails; `app` of the helpers has none, like a server without the provider's key.
import { ACCOUNT_HEADER } from "@app/shared";
import pino from "pino";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import { parseEmailSettings } from "../../server/config.ts";
import { EmailRefused, countEmail, createResendSender } from "../../server/email.ts";
import { EMAILS_PER_DAY } from "../../server/limits.ts";

import { cookieHeader } from "./cookies.js";
import { ORIGIN, api, mongoose, registerUser, uniqueIp, useDatabase } from "./helpers.js";

useDatabase();

let emails = [];
let failing = false;
let log = "";
const logger = pino({ level: "info" }, { write: (line) => (log += line) });
const sendEmail = async (email) => {
	if (failing) throw new EmailRefused("The email provider answered 500");
	emails.push(email);
};
const app = createApp({ sendEmail, resetAnswerMs: 0, logger });
beforeEach(() => {
	emails = [];
	failing = false;
	log = "";
});

const post = (path, body, { user, ip = uniqueIp(), to = app } = {}) => {
	const req = request(to).post(`/api/auth${path}`).set("Origin", ORIGIN).set("X-Forwarded-For", ip);
	if (user) req.set("Cookie", user.token).set(ACCOUNT_HEADER, user.id);
	return req.send(body);
};
const collection = (name) => mongoose.connection.db.collection(name);
const userOf = ({ id }) => collection("user").findOne({ _id: new mongoose.Types.ObjectId(id) });
const sessions = () => collection("session").countDocuments();
const tokenIn = ({ text }) => /#token=(\S+)/.exec(text)[1];
const confirm = ({ id }) =>
	collection("user").updateOne(
		{ _id: new mongoose.Types.ObjectId(id) },
		{ $set: { emailVerified: true } }
	);
const confirmedUser = async () => {
	const user = await registerUser();
	await confirm(user);
	return user;
};
const askReset = (email, options) => post("/request-password-reset", { email }, options);
/** The token of the link that this user gets. */
const resetToken = async (user) => {
	expect((await askReset(user.email)).status).toBe(200);
	return tokenIn(emails.at(-1));
};
const signIn = ({ email }, password, options) =>
	post("/sign-in/email", { email, password }, options);
const NEW = "a-brand-new-password";
const LATER = 2 * 60_000;
/** Runs this as if so much time had passed (negative: earlier). */
const later = async (ms, run) => {
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + ms });
	try {
		return await run();
	} finally {
		vi.useRealTimers();
	}
};

describe("confirming an address", () => {
	const signUp = () =>
		post("/sign-up/email", { name: "Ann", email: "Ann@example.test", password: "password-ann" });

	it("#468: a new account works at once, and gets a link that confirms its address", async () => {
		const res = await signUp();
		expect(res.status).toBe(200);
		expect(res.body.user.emailVerified).toBe(false);
		expect(cookieHeader(res)).toContain("session_token");
		expect(emails).toHaveLength(1);
		expect(emails[0]).toMatchObject({ to: "ann@example.test" });
		expect(emails[0].text).toContain(`${ORIGIN}/confirm-email#token=`);

		const user = { id: res.body.user.id, token: cookieHeader(res) };
		const token = tokenIn(emails[0]);
		expect((await post("/confirm-email", { token }, { user })).body).toEqual({ status: true });
		expect((await userOf(user)).emailVerified).toBe(true);
		expect((await post("/confirm-email", { token }, { user })).status).toBe(200); // a second click
	});

	it("#468: whoever gets the email for a mistyped address can't confirm it, and so can't get into the account", async () => {
		const res = await signUp();
		const token = tokenIn(emails[0]);
		const stranger = await registerUser();
		expect((await post("/confirm-email", { token })).status).toBe(401);
		const other = await post("/confirm-email", { token }, { user: stranger });
		expect(other.status).toBe(403);
		expect(other.body.code).toBe("OTHER_ACCOUNT");
		expect((await userOf(res.body.user)).emailVerified).toBe(false);
	});

	it("#468: the email of a new account counts, so signing up again and again sends no more of them", async () => {
		const res = await signUp();
		const user = { id: res.body.user.id, token: cookieHeader(res) };
		const again = await post("/send-verification-email", { email: "ann@example.test" }, { user });
		expect(again.status).toBe(429);
		await post("/delete-user", { password: "password-ann" }, { user });
		expect((await signUp()).status).toBe(200);
		expect(emails).toHaveLength(1);
	});

	it("#468: a sign-up goes through when the email can't be sent", async () => {
		failing = true;
		const res = await signUp();
		expect(res.status).toBe(200);
		expect(log).toContain("An email wasn't sent");
	});

	it("#468: an account from before asks for the link itself, once a minute", async () => {
		const user = await registerUser();
		const ask = () => post("/send-verification-email", { email: user.email }, { user });
		expect((await ask()).status).toBe(200);
		expect((await ask()).status).toBe(429);
		expect(emails).toHaveLength(1);
		expect((await later(LATER, ask)).status).toBe(200);
		await post("/confirm-email", { token: tokenIn(emails[0]) }, { user });
		expect((await userOf(user)).emailVerified).toBe(true);
	});

	it("#468: nobody can have the link sent without a session, for another address, or in another account's name", async () => {
		const [user, other] = [await registerUser(), await registerUser()];
		const ask = (body, options) => post("/send-verification-email", body, options);
		expect((await ask({ email: user.email })).status).toBe(401);
		expect((await ask({ email: other.email }, { user })).status).toBe(400);
		const mixed = { ...user, id: other.id };
		expect((await ask({ email: user.email }, { user: mixed })).status).toBe(409);
		expect(emails).toEqual([]);
	});

	it("#468: says so when the email can't be sent", async () => {
		const user = await registerUser();
		failing = true;
		const res = await post("/send-verification-email", { email: user.email }, { user });
		expect(res.status).toBe(503);
		expect(res.body.error.message).toBe("The email couldn't be sent. Please try again later.");
	});

	it("#468: emails that couldn't be sent, and refused requests, don't make the wait long", async () => {
		const user = await registerUser();
		const ask = (body = {}) =>
			post("/send-verification-email", { email: user.email, ...body }, { user });
		for (const body of [{ email: undefined }, { email: "a@example.test" }, { callbackURL: null }])
			expect((await ask(body)).status).toBe(400);
		failing = true;
		for (let i = 0; i < 5; i++) expect((await later(i * LATER, ask)).status).toBe(503);
		failing = false;
		expect((await later(5 * LATER, ask)).status).toBe(200);
	});

	it("#468: an email that wasn't sent takes back only itself, from the wait and from the day", async () => {
		const user = await registerUser();
		const ask = () => post("/send-verification-email", { email: user.email }, { user });
		const day = async () => (await collection("emailCounts").findOne({}))?.count;
		vi.useFakeTimers({ toFake: ["Date"], now: new Date().setUTCHours(9, 0, 0, 0) });
		try {
			const minutes = async (n, isFailing = false) => {
				vi.setSystemTime(Date.now() + n * 60_000);
				failing = isFailing;
				return (await ask()).status;
			};
			expect(await minutes(0)).toBe(200);
			expect(await minutes(2)).toBe(200);
			expect(await day()).toBe(2);
			expect(await minutes(11, true)).toBe(503);
			expect(await day()).toBe(2);
			expect(await minutes(2)).toBe(200); // the third email, so an hour's wait
			expect(await minutes(50)).toBe(429);
			expect(await day()).toBe(3);
		} finally {
			vi.useRealTimers();
		}
	});

	it("#468: an email that may have been sent all the same counts", async () => {
		const sender = createApp({
			logger,
			sendEmail: () => Promise.reject(new DOMException("Timed out", "TimeoutError")),
		});
		const user = await registerUser();
		const ask = { email: user.email };
		expect((await post("/send-verification-email", ask, { user, to: sender })).status).toBe(503);
		expect(await collection("emailCounts").findOne({})).toMatchObject({ count: 1 });
	});

	it("#468: a sign-up goes through when its email can't be counted, and the log says why", async () => {
		const attempts = Object.getPrototypeOf(collection("networkAttempts"));
		const { updateOne } = attempts;
		let calls = 0;
		const update = vi.spyOn(attempts, "updateOne").mockImplementation(function (filter, ...args) {
			// The network is counted first, then the email
			if (this.collectionName === "networkAttempts" && ++calls === 2)
				return Promise.reject(new Error("no primary"));
			return updateOne.call(this, filter, ...args);
		});
		const res = await signUp();
		update.mockRestore();
		expect(res.status).toBe(200);
		expect(emails).toEqual([]);
		expect(log).toMatch(/no primary.*Counting a new account's email failed/);
	});

	it("#468: refuses a wrong token, one that is too old, one of a deleted account, and the token of a new password", async () => {
		const user = await registerUser();
		await post("/send-verification-email", { email: user.email }, { user });
		const token = tokenIn(emails[0]);
		const refused = async (sent) => {
			const res = await post("/confirm-email", { token: sent }, { user });
			expect(res.status).toBe(400);
			expect(res.body.message).toMatch(/^This link doesn't work any more/);
		};
		await refused("nonsense");
		await refused(`${token}x`);
		await collection("networkAttempts").deleteMany({});
		// The session must be older still, and Better Auth's own limits are counted from now
		await collection("rateLimit").deleteMany({});
		const ask = () => post("/send-verification-email", { email: user.email }, { user });
		expect((await later(-25 * 3_600_000, ask)).status).toBe(200);
		await refused(tokenIn(emails[1]));
		await confirm(user);
		await refused(await resetToken(user));
		await post("/delete-user", { password: user.password }, { user });
		expect((await post("/confirm-email", { token }, { user })).status).toBe(401);
	});
});

describe("asking for a new password", () => {
	it("#468, #37: the same answer for a confirmed, an unconfirmed and an unknown address, but only the first gets a link", async () => {
		const [known, unconfirmed] = [await confirmedUser(), await registerUser()];
		const answers = [];
		for (const email of [known.email, unconfirmed.email, "nobody@example.test"]) {
			const { status, body, headers } = await askReset(email);
			answers.push({ status, body, cookie: headers["set-cookie"] });
		}
		expect(answers[0].status).toBe(200);
		expect(answers[1]).toEqual(answers[0]);
		expect(answers[2]).toEqual(answers[0]);
		expect(emails.map(({ to }) => to)).toEqual([known.email]);
		expect(emails[0].text).toContain(`${ORIGIN}/reset-password#token=`);
		expect(await collection("verification").countDocuments()).toBe(1);
	});

	it("#468, #37: the same answer when the email can't be sent", async () => {
		const user = await confirmedUser();
		const before = await askReset("nobody@example.test");
		failing = true;
		const res = await askReset(user.email);
		expect([res.status, res.body]).toEqual([before.status, before.body]);
		expect(log).toContain("An email wasn't sent");
	});

	it("#468, #37: the wait is the same for a known and an unknown address when the provider refuses the email", async () => {
		const user = await confirmedUser();
		failing = true;
		const answers = [];
		for (const email of [user.email, "nobody@example.test"]) {
			await askReset(email);
			await later(LATER, () => askReset(email));
			const { status, body } = await later(2 * LATER, () => askReset(email));
			answers.push({ status, body });
		}
		expect(answers[0].status).toBe(429);
		expect(answers[1]).toEqual(answers[0]);
	});

	it("#468, #37: takes the same time for each kind of address, with a slow sender and one that fails", async () => {
		const [known, second, unconfirmed] = [
			await confirmedUser(),
			await confirmedUser(),
			await registerUser(),
		];
		const slow = createApp({
			logger,
			resetAnswerMs: 700,
			sendEmail: async ({ to }) => {
				await new Promise((resolve) => setTimeout(resolve, 400));
				if (to === second.email) throw new Error("The email provider answered 500");
			},
		});
		const addresses = [known.email, second.email, unconfirmed.email, "nobody@example.test"];
		await askReset("warm-up@example.test", { to: slow });
		for (const email of addresses) {
			const start = performance.now();
			expect((await askReset(email, { to: slow })).status).toBe(200);
			const took = performance.now() - start;
			expect(took).toBeGreaterThan(680);
			expect(took).toBeLessThan(1000); // 1100 if the wait came on top of the sender's
		}
	});

	it("#468: a request that is refused doesn't keep the owner waiting", async () => {
		const user = await confirmedUser();
		for (const redirectTo of [null, 0, false, "/x"]) {
			const res = await post("/request-password-reset", { email: user.email, redirectTo });
			expect(res.status).toBe(400);
		}
		expect((await askReset(user.email)).status).toBe(200);
		expect(emails).toHaveLength(1);
	});

	it("#468: asking again too early doesn't count for the network", async () => {
		const ip = uniqueIp();
		for (let i = 0; i < 8; i++) {
			await collection("rateLimit").deleteMany({});
			await askReset("nobody@example.test", { ip });
		}
		await collection("rateLimit").deleteMany({});
		expect((await askReset("somebody@example.test", { ip })).status).toBe(200);
	});

	it("#468: a network that is refused doesn't keep the owner of an address waiting, also with requests at the same moment", async () => {
		const user = await confirmedUser();
		const ip = uniqueIp();
		for (let i = 0; i < 4; i++) {
			await collection("rateLimit").deleteMany({});
			await askReset(`a${i}@example.test`, { ip });
		}
		// One request is left. The network is counted between the two looks at it, as when they come at the same moment
		await collection("rateLimit").deleteMany({});
		const attempts = Object.getPrototypeOf(collection("networkAttempts"));
		const { findOne } = attempts;
		let isFirst = true;
		const look = vi.spyOn(attempts, "findOne").mockImplementation(async function (...args) {
			const found = await findOne.apply(this, args);
			if (this.collectionName === "networkAttempts" && isFirst) {
				isFirst = false;
				await askReset("last@example.test", { ip });
			}
			return found;
		});
		const res = await askReset(user.email, { ip });
		look.mockRestore();
		expect(res.status).toBe(429);
		expect((await askReset(user.email)).status).toBe(200);
		expect(emails.map(({ to }) => to)).toEqual([user.email]);
	});

	it("#468, #39: an account that is deleted meanwhile gets no email, and leaves no link", async () => {
		const user = await confirmedUser();
		const links = collection("verification");
		const { insertOne } = Object.getPrototypeOf(links);
		let isDeleted = false;
		const insert = vi
			.spyOn(Object.getPrototypeOf(links), "insertOne")
			.mockImplementation(async function (...args) {
				if (this.collectionName === "verification") {
					await collection("user").deleteOne({ _id: new mongoose.Types.ObjectId(user.id) });
					isDeleted = true;
				}
				return insertOne.apply(this, args);
			});
		expect((await askReset(user.email)).status).toBe(200);
		insert.mockRestore();
		expect(isDeleted).toBe(true);
		expect(emails).toEqual([]);
		expect(await links.countDocuments()).toBe(0);
	});

	it("#468: one email a minute for an address, whether it has an account or not", async () => {
		const user = await confirmedUser();
		for (const email of [user.email, "nobody@example.test"]) {
			expect((await askReset(email)).status).toBe(200);
			const res = await askReset(email.toUpperCase());
			expect(res.status).toBe(429);
			expect(res.body.message).toMatch(/Please try again in 1 minute\.$/);
			expect((await later(LATER, () => askReset(email))).status).toBe(200);
		}
	});

	it("#468: a network can't ask for one address after another", async () => {
		const ip = uniqueIp();
		const statuses = [];
		for (let i = 0; i < 6; i++) {
			await collection("rateLimit").deleteMany({}); // Better Auth's own limit, 3 in 10 seconds
			statuses.push((await askReset(`a${i}@example.test`, { ip })).status);
		}
		expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
	});

	it("#468: new accounts can't use up the emails of a day for new passwords", async () => {
		const user = await confirmedUser();
		const today = new Date().toISOString().slice(0, 10);
		const full = { _id: `${today}:confirmation`, count: EMAILS_PER_DAY.confirmation };
		await collection("emailCounts").insertOne({ ...full, at: new Date() });
		expect(await countEmail("confirmation")).toBe(false);
		await askReset(user.email);
		expect(emails).toHaveLength(1);
	});
});

describe("setting a new password with the link", () => {
	it("#468: works once; the old password and every session end", async () => {
		const user = await confirmedUser();
		await signIn(user, user.password);
		expect(await sessions()).toBe(2);
		const token = await resetToken(user);
		const res = await post("/reset-password", { token, newPassword: NEW });
		expect(res.status).toBe(200);
		expect(res.headers["set-cookie"]).toBeUndefined();
		expect(await sessions()).toBe(0);
		expect((await signIn(user, user.password)).status).toBe(401);
		expect((await signIn(user, NEW)).status).toBe(200);
		const again = await post("/reset-password", { token, newPassword: "another-password-1" });
		expect(again.status).toBe(400);
		expect((await signIn(user, NEW)).status).toBe(200);
	});

	it("#472: logs who replaced a password, by the id only, so that a restore doesn't bring back the old one", async () => {
		const user = await confirmedUser();
		const token = await resetToken(user);
		log = "";
		const refused = await post("/reset-password", { newPassword: NEW, token: `${token}x` });
		expect(refused.status).toBe(400);
		expect(log).not.toContain("Password replaced");
		expect((await post("/reset-password", { newPassword: NEW, token })).status).toBe(200);
		const session = cookieHeader(await signIn(user, NEW));
		const change = (currentPassword) =>
			post(
				"/change-password",
				{ currentPassword, newPassword: "another-new-password", revokeOtherSessions: true },
				{ user: { ...user, token: session } }
			);
		expect((await change("not-the-password")).status).toBe(400);
		expect((await change(NEW)).status).toBe(200);
		const lines = log.split("\n").filter(Boolean).map(JSON.parse);
		const replaced = lines.filter(({ msg }) => msg === "Password replaced");
		expect(replaced.map(({ userId }) => userId)).toEqual([user.id, user.id]);
		expect(log).not.toContain(user.email);
	});

	it("#468: of several links, the others stop working once one was used", async () => {
		const user = await confirmedUser();
		const first = await resetToken(user);
		const second = await later(LATER, () => resetToken(user));
		expect(second).not.toBe(first);
		await post("/reset-password", { token: second, newPassword: NEW });
		const res = await post("/reset-password", { token: first, newPassword: "another-password-1" });
		expect(res.status).toBe(400);
	});

	it("#468: a new password set on the Account page ends the links too", async () => {
		const user = await confirmedUser();
		const token = await resetToken(user);
		const change = { currentPassword: user.password, newPassword: NEW, revokeOtherSessions: true };
		expect((await post("/change-password", change, { user })).status).toBe(200);
		const res = await post("/reset-password", { token, newPassword: "another-password-1" });
		expect(res.status).toBe(400);
	});

	it("#468: only one of several uses at the same moment works", async () => {
		const token = await resetToken(await confirmedUser());
		const uses = ["first-password-1", "second-password-2", "third-password-3"].map((newPassword) =>
			post("/reset-password", { token, newPassword })
		);
		const statuses = (await Promise.all(uses)).map(({ status }) => status);
		expect(statuses.sort()).toEqual([200, 400, 400]);
	});

	it("#468, #423: takes the token in the body only", async () => {
		const token = await resetToken(await confirmedUser());
		const res = await post(`/reset-password?token=${token}`, { newPassword: NEW });
		expect(res.status).toBe(400);
		expect((await post("/reset-password", { token, newPassword: NEW })).status).toBe(200);
	});

	it("#468: not after an hour, and not with a changed token", async () => {
		const user = await confirmedUser();
		const token = await resetToken(user);
		const set = (sent) => post("/reset-password", { token: sent, newPassword: NEW });
		expect((await set(`${token}x`)).status).toBe(400);
		expect((await later(61 * 60_000, () => set(token))).status).toBe(400);
	});

	it("#423: refuses a password that is easy to guess, and the link still works", async () => {
		const user = await confirmedUser();
		const token = await resetToken(user);
		for (const newPassword of ["password123", user.email, "short"])
			expect((await post("/reset-password", { token, newPassword })).status).toBe(400);
		expect((await post("/reset-password", { token, newPassword: NEW })).status).toBe(200);
	});

	it("#481: ends the block of a network that tried too many wrong passwords", async () => {
		const user = await confirmedUser();
		const ip = uniqueIp();
		await signIn(user, "wrong-password", { ip });
		await collection("networkAttempts").updateMany(
			{},
			{ $set: { count: 10, nextAt: new Date(Date.now() + 3_600_000) } }
		);
		expect((await signIn(user, user.password, { ip })).status).toBe(429);
		await collection("networkAttempts").updateOne({ count: 1 }, { $set: { nextAt: new Date(0) } });
		const token = await resetToken(user);
		await post("/reset-password", { token, newPassword: NEW }, { ip });
		expect((await signIn(user, NEW, { ip })).status).toBe(200);
	});

	it("#468, #39: deleting the account ends its links, and leaves nothing of them", async () => {
		const user = await confirmedUser();
		const token = await resetToken(user);
		expect((await post("/delete-user", { password: user.password }, { user })).status).toBe(200);
		expect(await collection("verification").countDocuments()).toBe(0);
		expect((await post("/reset-password", { token, newPassword: NEW })).status).toBe(400);
	});
});

describe("what is stored and logged", () => {
	it("#468, B2-05: no token, link or address is in the log, and only a hash of the token in the database", async () => {
		const user = await registerUser();
		await post("/send-verification-email", { email: user.email }, { user });
		await post("/confirm-email", { token: tokenIn(emails[0]) }, { user });
		const token = await resetToken(user);
		await post("/reset-password", { token, newPassword: NEW });
		failing = true;
		await later(LATER, () => askReset(user.email));
		expect(log).toContain("/api/auth/reset-password");
		for (const secret of [tokenIn(emails[0]), token, user.email, NEW])
			expect(log).not.toContain(secret);

		failing = false;
		const stored = await later(110 * 60_000, () => resetToken(user));
		const links = await collection("verification").find({}).toArray();
		expect(links).not.toEqual([]);
		expect(JSON.stringify(links)).not.toContain(stored);
	});
});

describe("a server that can't send emails", () => {
	it("#468: says so for a request, and signing up works as before", async () => {
		const user = await registerUser(); // on the app without a sender
		const res = await api().post("/api/auth/request-password-reset").send({ email: user.email });
		expect(res.status).toBe(503);
		expect(res.body.error).toEqual({
			code: "unavailable",
			message: "This server can't send emails",
		});
	});
});

describe("the sender", () => {
	const send = createResendSender({ apiKey: "key-1", from: "Protocool <hello@example.test>" });
	const email = { to: "ann@example.test", subject: "S", text: "T", html: "<p>T</p>" };

	it("#468: gives Resend the email, with the key in a header", async () => {
		const answer = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
		await send(email);
		const [url, init] = answer.mock.calls[0];
		answer.mockRestore();
		expect(url).toBe("https://api.resend.com/emails");
		expect(init.headers.authorization).toBe("Bearer key-1");
		expect(JSON.parse(init.body)).toEqual({ from: "Protocool <hello@example.test>", ...email });
	});

	it("#468: fails without quoting the answer", async () => {
		const body = "ann@example.test is not allowed";
		const answer = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(new Response(body, { status: 403 }));
		const error = await send(email).catch((err) => err);
		expect(error).toBeInstanceOf(EmailRefused);
		expect(error.message).toBe("The email provider answered 403");
		answer.mockRestore();
	});

	it("#468: needs the key and the address together, or neither", () => {
		expect(parseEmailSettings(undefined, undefined)).toBeUndefined();
		expect(parseEmailSettings("", "")).toBeUndefined();
		expect(parseEmailSettings("key-1", "a@example.test")).toEqual({
			apiKey: "key-1",
			from: "a@example.test",
		});
		for (const half of [
			["key-1", undefined],
			[undefined, "a@example.test"],
		])
			expect(() => parseEmailSettings(...half)).toThrow(
				/^RESEND_API_KEY and EMAIL_FROM need each other$/
			);
	});
});
