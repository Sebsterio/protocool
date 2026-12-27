// Confirming the account's email address (A-37), and a new password through a link from an email (A-38).
import { db } from "@/data/db.ts";
import { ACCOUNT_HEADER } from "@app/shared";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { flushIo } from "../unit/support/async.ts";

import { getPath, renderApp, renderShell } from "./render.jsx";
import { startAccount, startGuest, user } from "./seed.js";
import { server } from "./server.js";

const click = async (name) => userEvent.click(await screen.findByRole("button", { name }));
const unconfirmed = { ...user, email: "ann@example.test", emailVerified: false };
const session = (who) =>
	http.get("*/api/auth/get-session", () =>
		HttpResponse.json(who && { user: who, session: { id: "s1" } })
	);
/** Answers this POST and keeps what was sent. */
const answer = (path, status = 200, body = { status: true }) => {
	const sent = [];
	server.use(
		http.post(`*/api/auth${path}`, async ({ request }) => {
			sent.push({ body: await request.json(), account: request.headers.get(ACCOUNT_HEADER) });
			return HttpResponse.json(body, { status });
		})
	);
	return sent;
};
const noSync = () =>
	server.use(http.post("*/api/sync", () => HttpResponse.json({}, { status: 503 })));

describe("Account page: an address that isn't confirmed", () => {
	beforeEach(async () => {
		noSync();
		await startAccount();
	});

	it("A-37: says so, and sends the email for this account", async () => {
		const sent = answer("/send-verification-email");
		await renderApp("/account", { user: unconfirmed });
		expect(await screen.findByText(/ann@example.test, isn't confirmed/)).toBeVisible();
		await click("Send confirmation email");
		expect(await screen.findByRole("status")).toHaveTextContent(/on its way to ann@example.test/);
		expect(sent).toEqual([{ body: { email: "ann@example.test" }, account: "u1" }]);
	});

	it("A-37: says nothing about a confirmed address", async () => {
		await renderApp("/account", { user: { ...unconfirmed, emailVerified: true } });
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
		expect(screen.queryByText(/isn't confirmed/)).toBeNull();
	});

	it("A-37: an address that was confirmed elsewhere meanwhile stops being offered", async () => {
		answer("/send-verification-email", 400, { message: "Email is already verified" });
		await renderApp("/account", { user: unconfirmed });
		await screen.findByText(/isn't confirmed/);
		server.use(session({ ...unconfirmed, emailVerified: true }));
		await click("Send confirmation email");
		expect(await screen.findByText("Email is already verified")).toBeVisible();
		await waitFor(() => expect(screen.queryByText(/isn't confirmed/)).toBeNull());
	});

	it("A-42, A-37: a failed request is an alert and a successful retry is a dismissible status", async () => {
		const error = { code: "unavailable", message: "The email couldn't be sent." };
		answer("/send-verification-email", 503, { error });
		await renderApp("/account", { user: unconfirmed });
		await screen.findByText(/isn't confirmed/);
		await click("Send confirmation email");
		expect(await screen.findByRole("alert")).toHaveTextContent("The email couldn't be sent.");
		expect(screen.getByRole("button", { name: "Send confirmation email" })).toBeEnabled();
		answer("/send-verification-email");
		await click("Send confirmation email");
		expect(await screen.findByRole("status")).toHaveTextContent(/on its way to ann@example.test/);
		expect(screen.queryByRole("alert")).toBeNull();
		await click("Dismiss message");
		expect(screen.queryByRole("status")).toBeNull();
	});
});

describe("The link that confirms an address", () => {
	const LINK = "/confirm-email#token=t-1";
	beforeEach(noSync);

	it("A-37: confirms on a press, not by itself, and the Account page knows", async () => {
		await startAccount();
		const sent = answer("/confirm-email");
		await renderApp(LINK, { user: unconfirmed });
		expect(await screen.findByText("You're logged in as Ann.")).toBeVisible();
		expect(globalThis.document.title).toBe("Confirm your email address · Protocool");
		expect(sent).toEqual([]);
		server.use(session({ ...unconfirmed, emailVerified: true }));
		await click("Confirm email address");
		expect(await screen.findByRole("status")).toHaveTextContent("Your email address is confirmed.");
		expect(sent).toEqual([{ body: { token: "t-1" }, account: "u1" }]);
		expect(getPath()).toBe("/account");
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
		expect(screen.queryByText(/isn't confirmed/)).toBeNull();
	});

	it("A-37: asks for a log in first, also on a device that was never used, and stays on the page", async () => {
		const sent = answer("/confirm-email");
		answer("/sign-in/email", 200, { user: unconfirmed, token: "t" });
		await renderApp(LINK);
		expect(await screen.findByText(/^Log in to the account/)).toBeVisible();
		expect(screen.queryByRole("button", { name: "Forgot your password?" })).toBeNull();
		await userEvent.type(screen.getByLabelText("Email"), "ann@example.test");
		await userEvent.type(screen.getByLabelText("Password"), "password-ann");
		server.use(session(unconfirmed));
		await click("Login");
		expect(await screen.findByText("You're logged in as Ann.")).toBeVisible();
		expect(getPath()).toBe("/confirm-email");
		await click("Confirm email address");
		// To the end, or its session lookup would reach the next test
		expect(await screen.findByRole("status")).toHaveTextContent("Your email address is confirmed.");
		expect(sent).toHaveLength(1);
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
	});

	it("A-37: shows why a link doesn't work", async () => {
		await startAccount();
		answer("/confirm-email", 403, { code: "OTHER_ACCOUNT", message: "Another account" });
		await renderApp(LINK, { user: unconfirmed });
		await screen.findByText("You're logged in as Ann.");
		await click("Confirm email address");
		expect(await screen.findByText("Another account")).toBeVisible();
		expect(getPath()).toBe("/confirm-email");
	});

	it("A-37, A-38: a link without its token says so", async () => {
		await renderApp("/confirm-email");
		expect(await screen.findByText(/This link is incomplete/)).toBeVisible();
		await click("Go to your account");
		expect(getPath()).toBe("/account");
	});
});

describe("A forgotten password", () => {
	beforeEach(noSync);

	it("A-38: the log in form offers the link, keeps the address typed, and answers the same for any", async () => {
		const sent = answer("/request-password-reset");
		await renderApp("/account");
		await click("Log in");
		await userEvent.type(screen.getByLabelText("Email"), "ann@example.test");
		await click("Forgot your password?");
		expect(globalThis.document.title).toBe("Forgot your password? · Protocool");
		expect(screen.getByLabelText("Email")).toHaveValue("ann@example.test");
		await click("Send link");
		expect(await screen.findByRole("status")).toHaveTextContent(
			/If this address belongs to an account/
		);
		expect(sent.map(({ body }) => body)).toEqual([{ email: "ann@example.test" }]);
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
	});

	it("A-38: too many requests show the wait, and the form stays", async () => {
		answer("/request-password-reset", 429, { message: "Please try again in 1 minute." });
		await renderApp("/account");
		await click("Log in");
		await click("Forgot your password?");
		await userEvent.type(screen.getByLabelText("Email"), "ann@example.test");
		await click("Send link");
		expect(await screen.findByRole("alert")).toHaveTextContent("Please try again in 1 minute.");
		expect(screen.getByLabelText("Email")).toHaveValue("ann@example.test");
	});

	const LINK = "/reset-password#token=t-2";
	const fillIn = async () => {
		await userEvent.type(await screen.findByLabelText("New password"), "a-new-password");
		await click("Set password");
	};

	it.each([
		["that was never used", () => undefined, null],
		["of a guest", startGuest, null],
		["that is logged in", startAccount, user],
	])("A-38: the link sets the password on a device %s", async (_what, start, who) => {
		await start();
		const sent = answer("/reset-password");
		await renderApp(LINK, { user: who });
		expect(await screen.findByText(/logs that account out on all devices/)).toBeVisible();
		expect(globalThis.document.title).toBe("Set a new password · Protocool");
		const before = await db.protocols.count();
		server.use(session(null));
		await fillIn();
		expect(await screen.findByRole("status")).toHaveTextContent(/Your new password is set/);
		expect(sent.map(({ body }) => body)).toEqual([{ token: "t-2", newPassword: "a-new-password" }]);
		expect(getPath()).toBe("/account");
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
		expect(await db.protocols.count()).toBe(before);
	});

	it.each([
		[
			{ code: "INVALID_TOKEN", message: "Invalid token" },
			/^This link doesn't work any more. If you have just set a password with it/,
		],
		[{ message: "This password is too easy to guess" }, "This password is too easy to guess"],
	])("A-38: shows why it failed, and keeps the form: %j", async (body, message) => {
		answer("/reset-password", 400, body);
		await renderApp(LINK);
		await fillIn();
		expect(await screen.findByText(message)).toBeVisible();
		expect(screen.getByLabelText("New password")).toHaveValue("a-new-password");
	});

	it("A-38: a link of another account leaves the one that is logged in, and says whose password it was", async () => {
		await startAccount();
		answer("/reset-password");
		await renderApp(LINK, { user });
		await fillIn();
		expect(
			await screen.findByText(/The account that the link was for is logged out/)
		).toBeVisible();
		expect(screen.queryByText(/Log in with it/)).toBeNull();
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
	});

	it.each([200, 503])(
		"A-38: a slow answer (%i) doesn't close a form that was opened since",
		async (status) => {
			const { promise, resolve } = Promise.withResolvers();
			let isAnswered = false;
			server.use(
				http.post("*/api/auth/request-password-reset", async () => {
					await promise;
					isAnswered = true;
					return HttpResponse.json({ message: "Late" }, { status });
				})
			);
			await renderApp("/account");
			await click("Log in");
			await click("Forgot your password?");
			await click("Send link");
			expect(await screen.findByText("This takes a few seconds.")).toBeVisible();
			await click("Back");
			await click("Log in");
			await userEvent.type(screen.getByLabelText("Password"), "typed");
			resolve();
			await waitFor(() => expect(isAnswered).toBe(true));
			await act(flushIo);
			expect(screen.getByLabelText("Password")).toHaveValue("typed");
			expect(screen.queryByText(/If this address belongs|Late/)).toBeNull();
		}
	);
});

describe("The pages of the links, while the server is slow or away", () => {
	const PAGES = [
		["/confirm-email", "Confirm email address", startAccount, unconfirmed],
		["/reset-password", "Set password", startGuest, null],
	];
	beforeEach(noSync);

	it.each(PAGES)(
		"A-37, A-38, #468: a late answer on %s leaves the user where they have gone",
		async (path, button, start, who) => {
			await start();
			const { promise, resolve } = Promise.withResolvers();
			server.use(
				http.post(`*/api/auth${path}`, async () => {
					await promise;
					return HttpResponse.json({ status: true });
				})
			);
			await renderShell(`${path}#token=t`, { user: who });
			await click(button);
			await userEvent.click(screen.getByRole("link", { name: "Settings" }));
			expect(getPath()).toBe("/settings");
			resolve();
			expect(await screen.findByText(/is confirmed\.|new password is set/)).toBeVisible();
			expect(getPath()).toBe("/settings");
		}
	);

	it.each(PAGES)("A-37, A-38: without an answer, %s says so", async (path, button, start, who) => {
		await start();
		server.use(http.post(`*/api/auth${path}`, () => HttpResponse.error()));
		await renderApp(`${path}#token=t`, { user: who });
		await click(button);
		expect(await screen.findByText(/^Can't reach the server/)).toBeVisible();
		expect(getPath()).toBe(path);
	});

	it.each([
		["/confirm-email", "/confirm-email#token=t", "Confirm email address"],
		["/send-verification-email", "/account", "Send confirmation email"],
	])("A-37: a session that has ended by %s says to log in", async (path, url, button) => {
		await startAccount();
		answer(path, 401, { message: "Unauthorized" });
		await renderApp(url, { user: unconfirmed });
		await screen.findByRole("button", { name: button });
		server.use(session(null));
		await click(button);
		expect(await screen.findByText(/You're signed out. Sign in again first/)).toBeVisible();
		expect(screen.queryByRole("button", { name: button })).toBeNull();
	});
});
