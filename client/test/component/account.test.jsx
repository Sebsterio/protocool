// The Account page (route "/", shown instead of every page until the user signs in or continues as a guest, and at
// "/account"): its main container is the account page container, and the form is containers/account/components/auth-form.
import { db } from "@/data/db.ts";
import { getMeta, getMode, setMeta, setMode } from "@/data/meta.ts";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dexie } from "dexie";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import Account from "@/containers/account";

import { flushIo } from "../unit/support/async.ts";

import { getPath, renderApp, renderAt, renderShell } from "./render.jsx";
import { startAccount, startGuest, user } from "./seed.js";
import { server } from "./server.js";
import { failWrites } from "./writes.js";

describe("Account page", () => {
	it("offers log in, create account and continue as guest to a visitor", async () => {
		await renderAt(Account, { url: "/" });
		expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled();
		expect(screen.getByRole("button", { name: "Create account" })).toBeEnabled();
		expect(screen.getByRole("button", { name: "Continue as guest" })).toBeEnabled();
	});

	it("A-28, #374: the forms have a title, and tell the browser what it can fill in", async () => {
		await renderAt(Account, { url: "/" });
		const fills = (label) => screen.getByLabelText(label).getAttribute("autocomplete");

		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		expect(globalThis.document.title).toBe("Log in · Protocool");
		expect(["Email", "Password"].map(fills)).toEqual(["email", "current-password"]);

		await userEvent.click(screen.getByRole("button", { name: "Back" }));
		expect(globalThis.document.title).toBe("Account · Protocool");
		await userEvent.click(screen.getByRole("button", { name: "Create account" }));
		expect(globalThis.document.title).toBe("Create account · Protocool");
		expect(["Name", "Email", "Password"].map(fills)).toEqual(["name", "email", "new-password"]);
	});

	it("continues as a guest: 'Continue as guest' sets the guest mode", async () => {
		await renderAt(Account, { url: "/" });
		await userEvent.click(screen.getByRole("button", { name: "Continue as guest" }));
		await waitFor(async () => expect(await getMode()).toBe("guest"));
	});

	it("#213: shows the reason when saving the guest choice fails, and stays on the page", async () => {
		await renderAt(Account, { url: "/" });
		failWrites(db.meta);
		await userEvent.click(screen.getByRole("button", { name: "Continue as guest" }));
		expect(await screen.findByText(/disk full/)).toBeVisible();
		expect(await getMode()).toBeUndefined();
	});

	it("A-18: tells a guest that the data is only on this device, once they are one", async () => {
		await renderAt(Account, { url: "/" });
		await screen.findByRole("button", { name: "Continue as guest" });
		expect(screen.queryByText(/only on this device/)).toBeNull();

		await act(startGuest);
		const notice = await screen.findByText(/Your data is only on this device/);
		expect(notice).toHaveTextContent("Some browsers delete a site's data");
		expect(notice).toHaveTextContent("With an account, there is a copy on the server.");
		// No offer from the browser, as on an iPhone: nothing about installing
		expect(screen.queryByText(/install/i)).toBeNull();
	});

	it("A-18: sends a guest whose device holds an account's data to that account, not to a new one", async () => {
		await startGuest();
		await setMeta("accountId", "u1"); // its session expired
		await renderAt(Account, { url: "/" });
		const notice = await screen.findByText(/This device also holds an account's data/);
		expect(notice).toHaveTextContent("What you change as a guest is only on this device.");
		expect(notice).toHaveTextContent("log in to that account");
		expect(notice).not.toHaveTextContent("With an account");
	});

	const askToLeave = async () => {
		await renderAt(Account, { url: "/" });
		await userEvent.click(await screen.findByRole("button", { name: "Leave guest mode" }));
		return screen.findByRole("alertdialog", { name: "Leave guest mode?" });
	};

	it("A-9: a guest confirms leaving; Cancel keeps everything, the other choice deletes it", async () => {
		await startGuest();
		const dialog = await askToLeave();
		expect(dialog).toHaveTextContent("create an account or log in first");
		expect(dialog).toHaveTextContent("Your theme, mode and tracker settings stay.");
		expect(dialog).not.toHaveTextContent("Unsent changes");

		await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
		expect(await getMode()).toBe("guest");

		await userEvent.click(screen.getByRole("button", { name: "Leave guest mode" }));
		await userEvent.click(await screen.findByRole("button", { name: "Delete data and leave" }));
		expect(await screen.findByRole("button", { name: "Continue as guest" })).toBeEnabled();
		expect(await getMode()).toBeUndefined();
	});

	it("A-9: warns about an account's data on the device and counts its unsent changes", async () => {
		await startGuest();
		await setMeta("accountId", "u1");
		const unsent = await db.outbox.count();
		const dialog = await askToLeave();
		expect(dialog).toHaveTextContent(`Unsent changes: ${unsent}.`);
		expect(dialog).toHaveTextContent("log in to that account first");
	});

	it("A-9: #439: says so when the account has no unsent changes", async () => {
		await startGuest();
		await setMeta("accountId", "u1");
		await db.outbox.clear();
		const dialog = await askToLeave();
		expect(dialog).toHaveTextContent("Unsent changes: none.");
		expect(dialog).toHaveTextContent(
			"this may be the last copy of its data: cancel, and stay in guest mode to use it."
		);
	});

	it("A-9: the confirmation closes when the device leaves guest mode meanwhile", async () => {
		await startGuest();
		await askToLeave();
		await setMode("account");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
	});

	it("A-9: shows the reason when deleting fails, and keeps the dialog and the data", async () => {
		await startGuest();
		await askToLeave();
		failWrites(db.meta);
		await userEvent.click(screen.getByRole("button", { name: "Delete data and leave" }));
		expect(await screen.findByText(/disk full/)).toBeVisible();
		expect(screen.getByRole("alertdialog")).toBeVisible();
		expect(await getMode()).toBe("guest");
	});

	it("shows the welcome heading and account actions when signed in", async () => {
		await startAccount();
		await renderAt(Account, { url: "/", user });
		expect(screen.getByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
		expect(screen.getByRole("button", { name: "Log out" })).toBeVisible();
		expect(screen.queryByRole("button", { name: "Log in" })).not.toBeInTheDocument();
	});

	it("labels the register form's fields, so they can be found by label (#66)", async () => {
		await renderAt(Account, { url: "/" });
		await userEvent.click(screen.getByRole("button", { name: "Create account" }));
		expect(screen.getByLabelText("Name")).toHaveAttribute("name", "name");
		expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
		expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
		expect(screen.getByRole("button", { name: "Register" })).toBeVisible();
	});

	it("gives every field of a form its own id, even with the same label in two forms (#66)", async () => {
		await renderAt(Account, { url: "/" });
		await userEvent.click(screen.getByRole("button", { name: "Create account" }));
		const ids = ["Name", "Email", "Password"].map((l) => screen.getByLabelText(l).id);
		expect(ids.every(Boolean)).toBe(true);
		expect(new Set(ids).size).toBe(3);
	});

	it("goes back from a form to the choices", async () => {
		await renderAt(Account, { url: "/" });
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		expect(screen.getByRole("button", { name: "Login" })).toBeVisible();
		await userEvent.click(screen.getByRole("button", { name: "Back" }));
		expect(screen.getByRole("button", { name: "Create account" })).toBeVisible();
	});

	it("posts the login form and shows the server's error message as an alert when the login fails", async () => {
		let body;
		server.use(
			http.post("*/api/auth/sign-in/email", async ({ request }) => {
				body = await request.json();
				return HttpResponse.json(
					{ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid credentials" },
					{ status: 401 }
				);
			})
		);
		await renderAt(Account, { url: "/" });

		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		await userEvent.type(screen.getByLabelText("Email"), "a@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "wrong-pass");
		await userEvent.click(screen.getByRole("button", { name: "Login" }));

		expect(await screen.findByText("Invalid credentials")).toBeVisible();
		expect(body).toMatchObject({ email: "a@example.com", password: "wrong-pass" });
		// Still a visitor: no mode was set, the choices are back after Back
		expect(await getMode()).toBeUndefined();
		await userEvent.click(screen.getByRole("button", { name: "Back" }));
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
	});

	it.each([
		["Log in", "sign-in", ["Email", "Password"]],
		["Create account", "sign-up", ["Name", "Email", "Password"]],
	])("#423: Enter in any field of %s sends the form, once", async (button, path, labels) => {
		let sent = 0;
		server.use(
			http.post(`*/api/auth/${path}/email`, () => {
				sent++;
				return HttpResponse.json({ message: "Not now" }, { status: 401 });
			})
		);
		await renderAt(Account, { url: "/" });
		await userEvent.click(screen.getByRole("button", { name: button }));
		for (const [index, label] of labels.entries()) {
			await userEvent.type(screen.getByLabelText(label), "a{Enter}");
			await waitFor(() => expect(sent).toBe(index + 1));
			await waitFor(() => expect(screen.getByLabelText(label)).toBeEnabled());
		}
		expect(sent).toBe(labels.length);
	});

	it("after a successful login the form closes, the user is welcomed and the account mode is set", async () => {
		server.use(
			http.post("*/api/auth/sign-in/email", () =>
				HttpResponse.json({ user: { id: "u1", name: "Ann", email: "a@example.com" }, token: "t" })
			)
		);
		await startGuest();
		await renderAt(Account, { url: "/" });

		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		await userEvent.type(screen.getByLabelText("Email"), "a@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Login" }));

		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
		expect(await getMode()).toBe("account");
		await act(flushIo); // the sign-in ends after the form has closed
	});
});

describe("Where a log in leads (A-30)", () => {
	afterEach(() => vi.restoreAllMocks());
	const takeSignIn = (answer) => {
		const respond = async () => {
			await answer;
			return HttpResponse.json({ user: { ...user, email: "ann@example.com" }, token: "t" });
		};
		server.use(
			http.post("*/api/auth/sign-in/email", respond),
			http.post("*/api/auth/sign-up/email", respond)
		);
	};
	const submit = async (button, fields, submitButton) => {
		await userEvent.click(await screen.findByRole("button", { name: button }));
		for (const [label, value] of fields) await userEvent.type(screen.getByLabelText(label), value);
		await userEvent.click(screen.getByRole("button", { name: submitButton }));
	};
	const CREDENTIALS = [
		["Email", "ann@example.com"],
		["Password", "secret-pass-1"],
	];
	const logIn = () => submit("Log in", CREDENTIALS, "Login");
	const expectTracker = async () => {
		await waitFor(() => expect(getPath()).toBe("/"));
		expect(await screen.findByRole("button", { name: "Today" })).toBeVisible();
	};

	it("A-30: Continue as guest on the Account page leads to the Tracker, also right after leaving guest mode", async () => {
		await startGuest();
		await renderApp("/account");
		await userEvent.click(await screen.findByRole("button", { name: "Leave guest mode" }));
		await userEvent.click(await screen.findByRole("button", { name: "Delete data and leave" }));
		await screen.findByRole("button", { name: "Continue as guest" });
		// The UI starts over for the emptied device, and a click on the old button does nothing. After a click that works,
		// the mode can be stored just after this reads it, and then the button is gone on the next try
		await waitFor(async () => {
			const button = screen.queryByRole("button", { name: "Continue as guest" });
			if (button) await userEvent.click(button);
			expect(await getMode()).toBe("guest");
		});
		await expectTracker();
	});

	it.each([
		["a log in", logIn],
		[
			"a new account",
			() => submit("Create account", [["Name", "Ann"], ...CREDENTIALS], "Register"),
		],
	])("A-30: %s on the Account page leads to the Tracker", async (_name, act) => {
		await startGuest();
		takeSignIn();
		await renderApp("/account");
		await act();
		await expectTracker();
	});

	it("A-30: a log in at another page's address opens that page", async () => {
		takeSignIn();
		await renderApp("/settings");
		await logIn();
		expect(await screen.findByRole("heading", { name: "Settings" })).toBeVisible();
		expect(getPath()).toBe("/settings");
	});

	it("A-30: a user who has closed the form before the server answers stays where they are", async () => {
		await startGuest();
		const answer = Promise.withResolvers();
		takeSignIn(answer.promise);
		await renderApp("/account");
		await logIn();
		await userEvent.click(screen.getByRole("button", { name: "Back" }));
		answer.resolve();
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
		expect(getPath()).toBe("/account");
	});

	it.each([
		["a visitor's log in", false],
		["a log in after the session has expired", true],
	])("A-30: %s on the Account page leads to the Tracker", async (_name, isExpired) => {
		if (isExpired) await startAccount();
		takeSignIn();
		await renderApp("/account");
		await logIn();
		await expectTracker();
	});

	describe("on a device with another account's data", () => {
		const logInAsAnn = async (isAccepted) => {
			await startGuest();
			await setMeta("accountId", "u2");
			await renderApp("/account");
			takeSignIn();
			server.use(
				http.get("*/api/auth/get-session", () =>
					HttpResponse.json({ user, session: { id: "s2" } })
				),
				http.post("*/api/auth/sign-out", () => HttpResponse.json({ success: true }))
			);
			vi.spyOn(globalThis, "confirm").mockReturnValue(isAccepted);
			// As slow as in a browser: the UI has started over for the emptied device before the account is joined
			const transaction = db.transaction.bind(db);
			vi.spyOn(db, "transaction").mockImplementation(async (...args) => {
				if (Dexie.currentTransaction) return transaction(...args);
				await new Promise((resolve) => setTimeout(resolve, 20));
				return transaction(...args);
			});
			await logIn();
			await waitFor(() => expect(globalThis.confirm).toHaveBeenCalled());
		};

		it("A-30, A-27: the log in leads to the Tracker once that data is cleared", async () => {
			await logInAsAnn(true);
			await expectTracker();
			expect(await getMeta("accountId")).toBe(user.id);
		});

		it("A-30, A-27: a refused question leaves the user on the Account page", async () => {
			await logInAsAnn(false);
			await waitFor(() => expect(screen.getByRole("button", { name: "Log in" })).toBeVisible());
			expect(getPath()).toBe("/account");
		});
	});

	it("A-30: a user who has gone to another page before the server answers stays there", async () => {
		await startAccount();
		const lookup = Promise.withResolvers();
		await renderShell("/account");
		server.use(
			http.get("*/api/auth/get-session", async () => {
				await lookup.promise;
				return HttpResponse.json(null);
			})
		);
		await userEvent.click(await screen.findByRole("button", { name: "Continue as guest" }));
		await userEvent.click(screen.getByRole("link", { name: "Settings" }));
		lookup.resolve();
		await waitFor(async () => expect(await getMode()).toBe("guest"));
		await act(flushIo);
		expect(getPath()).toBe("/settings");
	});
});
