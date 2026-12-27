// Signing in and out, and deleting the account, with the local data (the successors of the Redux logout and
// closeAccount thunk tests: #36 sign-out failures, #44 absolute paths, the delete flow).
import { useAlert } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { db } from "@/data/db.ts";
import { readDevice } from "@/data/device.ts";
import { resetDevice } from "@/data/empty-tables.ts";
import { joinDevice } from "@/data/local-data.ts";
import { countPending, getMeta, getMode, setMeta, setMode } from "@/data/meta.ts";
import { lockEntry } from "@/sync/entry-locks.ts";
import { pauseSync, resumeSync, startSync, syncNow } from "@/sync/sync-service.ts";
import { ACCOUNT_HEADER } from "@app/shared";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import Account from "@/containers/account";

import { flushIo } from "../unit/support/async.ts";
import { entryData } from "../unit/support/builders.ts";
import { clearDevice } from "../unit/support/clear-device.ts";
import { saveEntry } from "../unit/support/entries.ts";
import { page, scriptedSync, storedFrom } from "../unit/support/fake-sync-server.ts";
import { saveProtocol } from "../unit/support/save-protocol.ts";

import { renderAt, renderShell } from "./render.jsx";
import { startAccount, startGuest, target, user } from "./seed.js";
import { server } from "./server.js";
import { failWrites, holdWrites } from "./writes.js";

const alertText = () => globalThis.document.getElementById("alert").textContent;
const P1 = "11111111-1111-4111-8111-111111111111";
const formClosed = () => screen.findByRole("button", { name: /^Log (in|out)$/ });
// A sign-in or sign-up runs on after the form has closed (the sync, the starter protocol); a test must not end before it
// does, or the flow hits the next test's closed database and shows an alert after the environment is gone.
const signInEnded = async () => {
	await formClosed();
	await act(async () => {
		await syncNow(); // ends after the sign-in's own
		await flushIo();
	});
};

const SIGN_OUT_FAILED = "Couldn't sign out. Check your connection and try again.";

// POST /api/sync, with the answers each test scripts
const fake = scriptedSync();
const routeSync = () => server.use(http.post("*/api/sync", fake.handle));
/** The ids of every change sent. */
const sentIds = () => fake.pushes().flatMap((r) => r.changes.map((c) => c.id));

let stop;
afterEach(async () => {
	stop?.();
	stop = undefined;
	// Wait for the last run: a later request would reach the next test's script
	await pauseSync();
	resumeSync();
});

// The sync service as the app starts it (signed in); it sends the outbox at once
const withSync = () => {
	routeSync();
	stop = startSync({ userId: () => "u1", debounceMs: 60_000, intervalMs: 60_000 });
};
// The server takes the first push, which holds the starter protocol, the settings and the user's protocol
const takesFirstPush = () => {
	fake.push(0, storedFrom(1));
	fake.nothingNewAfter(3);
};

// The requests the page sends, by "METHOD /path"
const record = () => {
	const seen = [];
	server.events.on("request:start", ({ request }) =>
		seen.push(`${request.method} ${new URL(request.url).pathname}`)
	);
	return seen;
};

const signedInAccountPage = async () => {
	await startAccount();
	await renderAt(Account, { url: "/", user });
	await screen.findByRole("heading", { name: "Welcome, Ann" });
};

// Whose session the browser holds from here on, e.g. after a sign-in here or in another tab
const answerSession = (sessionUser) =>
	server.use(
		http.get("*/api/auth/get-session", () =>
			HttpResponse.json(sessionUser && { user: sessionUser, session: { id: "s2" } })
		)
	);

const logOut = () => userEvent.click(screen.getByRole("button", { name: "Log out" }));

const userData = async () => {
	await saveProtocol(P1, {
		name: "Mine",
		description: "",
		targets: [target("standard-arms", "arms")],
		sources: [],
	});
};

describe("Log out", () => {
	it("sends what is unsent, signs out at '/api/auth/sign-out', then clears the local data (starter again, no mode)", async () => {
		await signedInAccountPage();
		await userData();
		takesFirstPush();
		withSync();
		const seen = record();
		server.use(http.post("*/api/auth/sign-out", () => HttpResponse.json({ success: true })));

		await logOut();

		await waitFor(async () => expect(await getMode()).toBeUndefined());
		expect(sentIds()).toEqual([P1, "standard", "settings"]);
		expect(seen.filter((r) => r !== "POST /api/sync")).toContain("POST /api/auth/sign-out");
		expect((await db.protocols.toArray()).map((p) => p.id)).toEqual(["standard"]);
		expect(await db.entries.count()).toBe(0);
		// Back on the choices. Queried again each time: the page starts over once the device is cleared
		await waitFor(() => expect(screen.getByRole("button", { name: "Log in" })).toBeVisible());
	});

	it("asks before dropping changes that couldn't be sent, with their count; Cancel changes nothing", async () => {
		await signedInAccountPage();
		await userData();
		// Offline: the sync on start, and the one Log out tries
		fake.push(0, "network error");
		fake.push(0, "network error");
		withSync();
		const seen = record();
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);

		await logOut();

		await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
		expect(confirm.mock.calls[0][0]).toMatch(/^\d+ changes haven't been sent and will be lost/);
		expect(seen).not.toContain("POST /api/auth/sign-out");
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(screen.getByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
	});

	it("goes on when the user confirms losing the unsent changes", async () => {
		await signedInAccountPage();
		await userData();
		fake.push(0, "network error");
		fake.push(0, "network error");
		withSync();
		server.use(http.post("*/api/auth/sign-out", () => HttpResponse.json({ success: true })));
		vi.spyOn(globalThis, "confirm").mockReturnValue(true);

		await logOut();

		await waitFor(async () => expect(await db.protocols.get(P1)).toBeUndefined());
	});

	// #36: the session cookie is httpOnly, so a failed sign-out must leave the user signed in with an error
	it("a network error on sign-out: stays signed in, keeps the data and shows the error (#36)", async () => {
		await signedInAccountPage();
		await userData();
		takesFirstPush();
		withSync();
		server.use(http.post("*/api/auth/sign-out", () => HttpResponse.error()));

		await logOut();

		expect(await screen.findByText(SIGN_OUT_FAILED)).toBeVisible();
		expect(screen.getByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
		expect(await getMode()).toBe("account");
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it("a 500 on sign-out: the same as offline, nothing is cleared (#36)", async () => {
		await signedInAccountPage();
		await userData();
		takesFirstPush();
		withSync();
		server.use(
			http.post("*/api/auth/sign-out", () =>
				HttpResponse.json(
					{ error: { code: "internal", message: "Something went wrong" } },
					{ status: 500 }
				)
			)
		);

		await logOut();

		expect(await screen.findByText(SIGN_OUT_FAILED)).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it("a 401 on sign-out (the session already ended): the local data is cleared", async () => {
		await signedInAccountPage();
		await userData();
		takesFirstPush();
		withSync();
		server.use(
			http.post("*/api/auth/sign-out", () =>
				HttpResponse.json(
					{ error: { code: "unauthorized", message: "Not signed in" } },
					{ status: 401 }
				)
			)
		);

		await logOut();

		await waitFor(async () => expect(await db.protocols.get(P1)).toBeUndefined());
		expect(screen.queryByText(SIGN_OUT_FAILED)).toBeNull();
	});
});

describe("Log out, an entry that is being edited", () => {
	it("M-29, #423: sends it too, and doesn't ask about losing it", async () => {
		await signedInAccountPage();
		await userData();
		takesFirstPush();
		withSync();
		await waitFor(async () => expect(await db.outbox.count()).toBe(0));
		const DATE = "2026-01-01";
		const release = lockEntry(`${DATE}:standard-arms`);
		onTestFinished(release);
		await saveEntry(DATE, "standard-arms", entryData(DATE, "standard-arms"));
		fake.push(3, storedFrom(4));
		fake.nothingNewAfter(4);
		server.use(http.post("*/api/auth/sign-out", () => HttpResponse.json({ success: true })));
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);

		await logOut();

		await waitFor(async () => expect(await getMode()).toBeUndefined());
		expect(confirm).not.toHaveBeenCalled();
		expect(sentIds()).toContain(`${DATE}:standard-arms`);
	});
});

describe("Log out, while it runs", () => {
	it("#423: a second press doesn't start another one", async () => {
		await signedInAccountPage();
		vi.spyOn(globalThis, "confirm").mockReturnValue(true); // the unsent changes may go
		const answer = Promise.withResolvers();
		const seen = record();
		server.use(
			http.post("*/api/auth/sign-out", async () => {
				await answer.promise;
				return HttpResponse.json({ success: true });
			})
		);
		await logOut();
		await waitFor(() => expect(seen).toContain("POST /api/auth/sign-out"));
		expect(screen.getByRole("button", { name: "Log out" })).toHaveAttribute(
			"aria-disabled",
			"true"
		);
		await logOut();
		answer.resolve();
		await waitFor(async () => expect(await getMode()).toBeUndefined());
		expect(seen.filter((r) => r === "POST /api/auth/sign-out")).toHaveLength(1);
	});
});

describe("Change password, and Log out other devices", () => {
	const PATH = "*/api/auth/change-password";
	const fillIn = async () => {
		await userEvent.click(screen.getByRole("button", { name: "Change password" }));
		await userEvent.type(screen.getByLabelText("Old password"), "old-pw-1");
		await userEvent.type(screen.getByLabelText("New password"), "new-pw-22");
		await userEvent.click(screen.getByRole("button", { name: "Change password" }));
	};

	it("#423: sends both passwords for this account, ends the other sessions, and says so", async () => {
		await signedInAccountPage();
		const sent = Promise.withResolvers();
		server.use(
			http.post(PATH, async ({ request }) => {
				sent.resolve([request.headers.get(ACCOUNT_HEADER), await request.json()]);
				return HttpResponse.json({ token: "t2", user });
			})
		);
		await fillIn();
		expect(await sent.promise).toEqual([
			"u1",
			{ currentPassword: "old-pw-1", newPassword: "new-pw-22", revokeOtherSessions: true },
		]);
		expect(await screen.findByRole("status")).toHaveTextContent(/Your password is changed/);
		expect(screen.getByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
	});

	it("#423: a refusal shows the reason and keeps the form", async () => {
		await signedInAccountPage();
		server.use(
			http.post(PATH, () => HttpResponse.json({ message: "Invalid password" }, { status: 400 }))
		);
		await fillIn();
		expect(await screen.findByText("Invalid password")).toBeVisible();
		expect(screen.getByLabelText("New password")).toHaveValue("new-pw-22");
	});

	it("#423: a session that has ended meanwhile ends here too, and the data stays", async () => {
		await signedInAccountPage();
		await userData();
		server.use(
			http.post(PATH, () => HttpResponse.json({ message: "Unauthorized" }, { status: 401 }))
		);
		await fillIn();
		expect(await screen.findByText(/You're signed out/)).toBeVisible();
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it.each([
		["no answer", () => HttpResponse.error()],
		["a server error", () => HttpResponse.json({}, { status: 500 })],
	])(
		"#423: after %s, and with the session gone, says that the password may be changed",
		async (_what, answer) => {
			await signedInAccountPage();
			server.use(
				http.post(PATH, answer),
				http.get("*/api/auth/get-session", () => HttpResponse.json(null))
			);
			await fillIn();
			expect(await screen.findByText(/your password may be changed/)).toBeVisible();
			expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
		}
	);

	it("#423: without any answer, the next try says so when it finds no session", async () => {
		await signedInAccountPage();
		server.use(
			http.post(PATH, () => HttpResponse.error()),
			http.get("*/api/auth/get-session", () => HttpResponse.error())
		);
		await fillIn();
		expect(await screen.findByText(/may or may not be changed/)).toBeVisible();
		server.use(http.post(PATH, () => HttpResponse.json({}, { status: 401 })));
		await userEvent.click(screen.getByRole("button", { name: "Change password" }));
		expect(await screen.findByText(/your password may be changed/)).toBeVisible();
	});

	it("#423: while it runs, the page reopened doesn't start another one or log out", async () => {
		await signedInAccountPage();
		const answer = Promise.withResolvers();
		const seen = record();
		server.use(
			http.post(PATH, async () => {
				await answer.promise;
				return HttpResponse.json({ token: "t2", user });
			})
		);
		await fillIn();
		await waitFor(() => expect(seen).toContain("POST /api/auth/change-password"));
		await userEvent.click(screen.getByRole("button", { name: "Back" }));
		await logOut();
		expect(await screen.findByText(/still being changed/)).toBeVisible();
		expect(seen).not.toContain("POST /api/auth/sign-out");
		answer.resolve();
	});

	it("#423: doesn't start while a log out runs, whose session it would replace", async () => {
		await signedInAccountPage();
		vi.spyOn(globalThis, "confirm").mockReturnValue(true);
		const answer = Promise.withResolvers();
		const seen = record();
		server.use(
			http.post("*/api/auth/sign-out", async () => {
				await answer.promise;
				return HttpResponse.json({ success: true });
			})
		);
		await logOut();
		await waitFor(() => expect(seen).toContain("POST /api/auth/sign-out"));
		await fillIn();
		expect(
			await screen.findByText(/wasn't changed: something else is still running/)
		).toBeVisible();
		expect(seen).not.toContain("POST /api/auth/change-password");
		answer.resolve();
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
	});

	it("#423: a sync that finds the session gone after an unconfirmed change says so too", async () => {
		await startAccount();
		let refresh;
		const Refresh = () => {
			const auth = useAuth();
			useEffect(() => void (refresh = auth.refresh), [auth.refresh]);
			return null;
		};
		answerSession(user);
		await renderAt(Account, { url: "/", user, Startup: Refresh });
		await screen.findByRole("heading", { name: "Welcome, Ann" });
		server.use(
			http.post(PATH, () => HttpResponse.error()),
			http.get("*/api/auth/get-session", () => HttpResponse.error())
		);
		await fillIn();
		await screen.findByText(/may or may not be changed/);
		answerSession(null);
		await act(refresh);
		expect(await screen.findByText(/your password may be changed/)).toBeVisible();
	});

	it("#423: syncs again after the change, also when a sync was refused meanwhile", async () => {
		await signedInAccountPage();
		server.use(
			http.post("*/api/sync", () => new HttpResponse(null, { status: 401 })),
			http.post(PATH, () => HttpResponse.json({ token: "t2", user }))
		);
		stop = startSync({ userId: () => "u1", debounceMs: 60_000, intervalMs: 60_000 });
		await syncNow();
		const seen = record();
		await fillIn();
		expect(await screen.findByRole("status")).toHaveTextContent(/Your password is changed/);
		await waitFor(() => expect(seen).toContain("POST /api/sync"));
	});

	it.each([
		["Change password", PATH, fillIn],
		[
			"Log out other devices",
			"*/api/auth/revoke-other-sessions",
			() => userEvent.click(screen.getByRole("button", { name: "Log out other devices" })),
		],
	])(
		"#423: %s does nothing when the browser has another account's session",
		async (_what, path, act) => {
			await signedInAccountPage();
			server.use(http.post(path, () => HttpResponse.json({ message: "x" }, { status: 409 })));
			await act();
			expect(await screen.findByText(/^Nothing was done/)).toBeVisible();
		}
	);

	it("#423: Log out other devices, without an answer, says that the server can't be reached", async () => {
		await signedInAccountPage();
		server.use(http.post("*/api/auth/revoke-other-sessions", () => HttpResponse.error()));
		await userEvent.click(screen.getByRole("button", { name: "Log out other devices" }));
		expect(await screen.findByText(/^Can't reach the server/)).toBeVisible();
	});

	it("#423: Log out other devices, when this session has ended meanwhile, logs out here too", async () => {
		await signedInAccountPage();
		server.use(
			http.post("*/api/auth/revoke-other-sessions", () => HttpResponse.json({}, { status: 401 }))
		);
		await userEvent.click(screen.getByRole("button", { name: "Log out other devices" }));
		expect(await screen.findByText(/You're signed out/)).toBeVisible();
	});

	it("#423: Log out other devices ends the other sessions and stays logged in", async () => {
		await signedInAccountPage();
		const account = Promise.withResolvers();
		server.use(
			http.post("*/api/auth/revoke-other-sessions", ({ request }) => {
				account.resolve(request.headers.get(ACCOUNT_HEADER));
				return HttpResponse.json({ status: true });
			})
		);
		await userEvent.click(screen.getByRole("button", { name: "Log out other devices" }));
		expect(await account.promise).toBe("u1");
		expect(await screen.findByRole("status")).toHaveTextContent(
			/You're logged out on all other devices/
		);
		expect(screen.getByRole("button", { name: "Log out" })).toBeVisible();
	});
});

describe("Log out, rejected changes", () => {
	it("counts the changes the server refused among the unsent ones in the warning", async () => {
		await signedInAccountPage();
		await userData();
		takesFirstPush();
		withSync();
		// Settle the first sync (it clears the refused marks at the start), then mark one row as refused
		await waitFor(async () => expect(await db.outbox.count()).toBe(0));
		await db.outbox.put({
			key: `protocol:${P1}`,
			type: "protocol",
			id: P1,
			hlc: "0".repeat(15) + ":00001:" + "a".repeat(16),
			rejected: 1,
		});
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);

		await logOut();

		await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
		expect(confirm.mock.calls[0][0]).toMatch(/^1 change hasn't been sent and will be lost/);
		expect(await db.protocols.get(P1)).toBeDefined();
	});
});

describe("Delete account", () => {
	const openDeleteForm = async () => {
		await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
		await userEvent.type(screen.getByLabelText("Password"), "pw");
		await userEvent.click(screen.getByRole("button", { name: "CLOSE ACCOUNT" }));
	};
	const pathOf = (r) => new URL(r.url).pathname;

	it("posts only the password to an absolute '/api/auth/delete-user' (#44), then clears the local data without a sign-out", async () => {
		await signedInAccountPage();
		await userData();
		const seen = record();
		let body;
		server.use(
			http.post("*/api/auth/delete-user", async ({ request }) => {
				body = await request.json();
				expect(pathOf(request)).toBe("/api/auth/delete-user");
				return HttpResponse.json({ success: true });
			})
		);

		await openDeleteForm();

		await waitFor(async () => expect(await db.protocols.get(P1)).toBeUndefined());
		expect(body).toEqual({ password: "pw" });
		expect(seen.filter((r) => r !== "GET /api/auth/get-session")).toEqual([
			"POST /api/auth/delete-user",
		]);
		expect(await getMode()).toBeUndefined();
		expect((await db.protocols.toArray()).map((p) => p.id)).toEqual(["standard"]);
	});

	it("with a wrong password: shows the error as an alert and deletes nothing", async () => {
		await signedInAccountPage();
		await userData();
		const seen = record();
		server.use(
			http.post("*/api/auth/delete-user", () =>
				HttpResponse.json(
					{ code: "INVALID_PASSWORD", message: "Invalid password" },
					{ status: 400 }
				)
			)
		);

		await openDeleteForm();

		expect(await screen.findByText("Invalid password")).toBeVisible();
		expect(seen.filter((r) => r !== "GET /api/auth/get-session")).toEqual([
			"POST /api/auth/delete-user",
		]);
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMode()).toBe("account");
	});

	it("#223: after a refused deletion the focus is back on the button, for the keyboard", async () => {
		await signedInAccountPage();
		server.use(
			http.post("*/api/auth/delete-user", () =>
				HttpResponse.json({ message: "Invalid password" }, { status: 400 })
			)
		);
		await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
		await userEvent.type(screen.getByLabelText("Password"), "pw");
		await userEvent.tab();
		expect(screen.getByRole("button", { name: "CLOSE ACCOUNT" })).toHaveFocus();
		await userEvent.keyboard("{Enter}");
		await screen.findByText("Invalid password");
		await waitFor(() =>
			expect(screen.getByRole("button", { name: "CLOSE ACCOUNT" })).toHaveFocus()
		);
	});

	it("#423: Enter in the password box doesn't delete the account", async () => {
		await signedInAccountPage();
		const seen = record();
		await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
		await userEvent.type(screen.getByLabelText("Password"), "pw{Enter}");
		expect(seen.map(pathOf)).not.toContain("/api/auth/delete-user");
		expect(screen.getByRole("button", { name: "CLOSE ACCOUNT" })).toBeEnabled();
	});

	it("#223: says what will be deleted and what stays, before the password is asked for", async () => {
		await signedInAccountPage();
		await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
		expect(screen.getByText(/everything you published, on the server and on this/)).toBeVisible();
		const stays = screen.getByText(/Two things stay/);
		expect(stays).toHaveTextContent("Your other devices keep their copy until you clear it there");
		expect(stays).toHaveTextContent("imported from you keep your name");
	});

	it("#223: when the device can't be cleared after the deletion, says so, and Clear this device does it", async () => {
		await signedInAccountPage();
		await userData();
		server.use(
			http.post("*/api/auth/delete-user", () => {
				answerSession(null);
				return HttpResponse.json({ success: true });
			})
		);
		const recover = failWrites(db.meta);

		await openDeleteForm();

		expect(await screen.findByText(/Your account was deleted, but this device/)).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();

		recover();
		await userEvent.click(await screen.findByRole("button", { name: "Clear this device" }));
		await userEvent.click(await screen.findByRole("button", { name: "Delete data" }));
		await waitFor(async () => expect(await db.protocols.get(P1)).toBeUndefined());
		expect(await getMeta("accountId")).toBeUndefined();
	});

	const LOST_ANSWERS = {
		"the connection drops": () => HttpResponse.error(),
		"the server answers 500": () => new HttpResponse(null, { status: 500 }),
		"an earlier try had deleted it (401)": () => new HttpResponse(null, { status: 401 }),
	};
	for (const [name, answer] of Object.entries(LOST_ANSWERS)) {
		it(`#223: ${name} and the session is gone: signed out, the data kept, and Clear this device offered`, async () => {
			await signedInAccountPage();
			await userData();
			server.use(
				http.post("*/api/auth/delete-user", () => {
					answerSession(null);
					return answer();
				})
			);
			await openDeleteForm();
			expect(await screen.findByText(/the server didn't confirm the deletion/)).toBeVisible();
			expect(await screen.findByRole("button", { name: "Clear this device" })).toBeVisible();
			expect(await db.protocols.get(P1)).toBeDefined();
		});
	}

	it("#223: a failure while the session goes on: still signed in, nothing deleted", async () => {
		await signedInAccountPage();
		await userData();
		answerSession(user);
		server.use(http.post("*/api/auth/delete-user", () => new HttpResponse(null, { status: 500 })));
		await openDeleteForm();
		expect(await screen.findByText(/you're still logged in/)).toBeVisible();
		expect(screen.getByRole("button", { name: "CLOSE ACCOUNT" })).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it("#223: when the server can't be reached at all, says that it isn't known, and stays signed in", async () => {
		await signedInAccountPage();
		await userData();
		server.use(
			http.post("*/api/auth/delete-user", () => HttpResponse.error()),
			http.get("*/api/auth/get-session", () => HttpResponse.error())
		);
		await openDeleteForm();
		expect(await screen.findByText(/may or may not be deleted/)).toBeVisible();
		expect(screen.getByRole("button", { name: "CLOSE ACCOUNT" })).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it("#223: when the next lookup finds the session gone, says that the account may be deleted, not only expired", async () => {
		let refresh;
		const Probe = () => {
			({ refresh } = useAuth());
			return <Account />;
		};
		await startAccount();
		await renderAt(Probe, { url: "/account", user });
		await screen.findByRole("heading", { name: "Welcome, Ann" });
		await userData();
		server.use(
			http.post("*/api/auth/delete-user", () => HttpResponse.error()),
			http.get("*/api/auth/get-session", () => HttpResponse.error())
		);
		await openDeleteForm();
		await screen.findByText(/may or may not be deleted/);

		answerSession(null); // the connection is back
		await act(refresh); // as after a refused sync
		expect(await screen.findByText(/the server didn't confirm the deletion/)).toBeVisible();
		expect(screen.queryByText(/session has expired/)).toBeNull();
		expect(await screen.findByRole("button", { name: "Clear this device" })).toBeVisible();
	});

	it("#223: a refused second try doesn't make it forget that the first may have worked", async () => {
		let refresh;
		const Probe = () => {
			({ refresh } = useAuth());
			return <Account />;
		};
		await startAccount();
		await renderAt(Probe, { url: "/account", user });
		await screen.findByRole("heading", { name: "Welcome, Ann" });
		server.use(
			http.post("*/api/auth/delete-user", () => HttpResponse.error()),
			http.get("*/api/auth/get-session", () => HttpResponse.error())
		);
		await openDeleteForm();
		await screen.findByText(/may or may not be deleted/);
		server.use(
			http.post("*/api/auth/delete-user", () =>
				HttpResponse.json({ message: "Too many requests" }, { status: 429 })
			)
		);
		await userEvent.click(screen.getByRole("button", { name: "CLOSE ACCOUNT" }));
		await screen.findByText("Too many requests");

		answerSession(null);
		await act(refresh);
		expect(await screen.findByText(/the server didn't confirm the deletion/)).toBeVisible();
	});

	it("#223: after an unconfirmed deletion, a Log out that clears the device leaves no alert about its data", async () => {
		await startAccount();
		server.use(http.post("*/api/sync", () => HttpResponse.error())); // offline at first
		await renderAt(Account, { url: "/", user, Startup });
		await screen.findByRole("heading", { name: "Welcome, Ann" });
		await pauseSync();
		resumeSync();
		await db.outbox.clear();
		server.use(
			http.post("*/api/auth/delete-user", () => HttpResponse.error()),
			http.get("*/api/auth/get-session", () => HttpResponse.error())
		);
		await openDeleteForm();
		await screen.findByText(/may or may not be deleted/);
		// It had worked: from here on there is no session
		answerSession(null);
		const answer = Promise.withResolvers();
		server.use(
			http.post("*/api/sync", () => new HttpResponse(null, { status: 401 })),
			http.post("*/api/auth/sign-out", async () => {
				await answer.promise;
				return new HttpResponse(null, { status: 401 });
			})
		);
		await userEvent.click(screen.getByRole("button", { name: "Back" }));
		await logOut();
		await screen.findByText(/didn't confirm the deletion/); // from the refused sync
		answer.resolve();
		await waitFor(async () => expect(await getMeta("accountId")).toBeUndefined());
		await formClosed();
		await waitFor(() => expect(screen.queryByText(/didn't confirm the deletion/)).toBeNull());
	});

	it("#223: the delete form doesn't open again when its user is signed in again", async () => {
		await signedInAccountPage();
		await userData();
		server.use(
			http.post("*/api/auth/delete-user", () => {
				answerSession(null);
				return HttpResponse.error();
			})
		);
		await openDeleteForm();
		await userEvent.click(await screen.findByRole("button", { name: "Clear this device" }));
		answerSession(user); // signed in again in another tab
		await userEvent.click(await screen.findByRole("button", { name: "Delete data" }));
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
		expect(screen.queryByRole("button", { name: "CLOSE ACCOUNT" })).toBeNull();
	});

	it("#223, #321: after a deletion that worked, no alert says that it wasn't confirmed", async () => {
		await startAccount();
		server.use(http.post("*/api/sync", () => HttpResponse.error())); // offline at first
		await renderAt(Account, { url: "/", user, Startup });
		await screen.findByRole("heading", { name: "Welcome, Ann" });
		await pauseSync();
		resumeSync();
		const answer = Promise.withResolvers();
		server.use(
			http.post("*/api/auth/delete-user", async () => {
				await answer.promise;
				return HttpResponse.json({ success: true });
			}),
			http.post("*/api/sync", () => new HttpResponse(null, { status: 401 }))
		);
		await openDeleteForm();
		// The account is gone, and a sync learns of it before the answer is here
		answerSession(null);
		await syncNow();
		await screen.findByText(/didn't confirm the deletion/);
		answer.resolve();
		await waitFor(async () => expect(await getMeta("accountId")).toBeUndefined());
		await formClosed();
		await waitFor(() => expect(screen.queryByText(/didn't confirm the deletion/)).toBeNull());
	});

	it("#223: a double click sends one deletion and ends without an alert", async () => {
		await signedInAccountPage();
		await userData();
		const answer = Promise.withResolvers();
		let requests = 0;
		server.use(
			http.post("*/api/auth/delete-user", async () => {
				requests++;
				await answer.promise;
				answerSession(null);
				return HttpResponse.json({ success: true });
			})
		);
		await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
		await userEvent.type(screen.getByLabelText("Password"), "pw");
		await userEvent.dblClick(screen.getByRole("button", { name: "CLOSE ACCOUNT" }));
		answer.resolve();
		await waitFor(async () => expect(await db.protocols.get(P1)).toBeUndefined());
		await formClosed();
		expect(requests).toBe(1);
		expect(screen.queryByText(/didn't confirm/)).toBeNull();
	});

	it("#223: a lost answer when the browser's session is another user's by then: no longer signed in, and says so", async () => {
		await signedInAccountPage();
		await userData();
		server.use(
			http.post("*/api/auth/delete-user", () => {
				answerSession({ id: "u2", name: "Bob" });
				return HttpResponse.error();
			})
		);
		await openDeleteForm();
		expect(
			await screen.findByText(/signed in to another account now, and the server/)
		).toBeVisible();
		expect(screen.queryByRole("button", { name: "CLOSE ACCOUNT" })).toBeNull();
		expect(await db.protocols.get(P1)).toBeDefined();
	});
});

describe("Clear this device", () => {
	// The device holds the account's data and the session has ended
	const signedOut = async () => {
		await startAccount();
		await userData();
		await renderAt(Account, { url: "/" });
	};
	const openDialog = async () => {
		await userEvent.click(await screen.findByRole("button", { name: "Clear this device" }));
		return screen.findByRole("alertdialog", { name: "Clear this device?" });
	};
	const confirm = () => userEvent.click(screen.getByRole("button", { name: "Delete data" }));

	const button = () => screen.queryByRole("button", { name: "Clear this device" });

	it("#223: isn't offered to a signed-in user", async () => {
		await signedInAccountPage();
		await flushIo();
		expect(button()).toBeNull();
	});

	it("#223: isn't offered to a visitor, whose device holds no account's data", async () => {
		await renderAt(Account, { url: "/" });
		await screen.findByRole("button", { name: "Continue as guest" });
		await flushIo();
		expect(button()).toBeNull();
	});

	it("#223: isn't offered in guest mode, also when the device holds an account's data: Leave guest mode is", async () => {
		await startGuest();
		await setMeta("accountId", "u1");
		await renderAt(Account, { url: "/" });
		await screen.findByRole("button", { name: "Leave guest mode" });
		await flushIo();
		expect(button()).toBeNull();
	});

	it("#223: asks first, with the count of unsent changes; Cancel keeps everything", async () => {
		await signedOut();
		const unsent = await countPending();
		expect(unsent).toBeGreaterThan(0);
		const dialog = await openDialog();
		expect(dialog).toHaveTextContent(`Unsent changes: ${unsent}.`);
		expect(dialog).toHaveTextContent("cancel, and continue as guest to use it."); // #439
		await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it("#223: deletes the account's data after a reload, and the button goes", async () => {
		await signedOut();
		await openDialog();
		await confirm();
		await waitFor(async () => expect(await db.protocols.get(P1)).toBeUndefined());
		expect(await getMeta("accountId")).toBeUndefined();
		expect(await getMode()).toBeUndefined();
		await waitFor(() =>
			expect(screen.queryByRole("button", { name: "Clear this device" })).toBeNull()
		);
		expect(screen.queryByText(/session has expired/)).toBeNull(); // it no longer matters
	});

	it("#223: a failure shows the reason and keeps the data, and it can be tried again", async () => {
		await signedOut();
		await openDialog();
		const recover = failWrites(db.meta);
		await confirm();
		expect(await screen.findByText(/disk full/)).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
		recover();
		await confirm();
		await waitFor(async () => expect(await db.protocols.get(P1)).toBeUndefined());
	});

	it("#223: deletes nothing when the user is signed in again by now", async () => {
		await signedOut();
		await openDialog();
		answerSession(user);
		await confirm();
		expect(await screen.findByText(/you're signed in again/)).toBeVisible();
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it("#223: deletes nothing when another tab saves a change after the user has confirmed", async () => {
		const P2 = "22222222-2222-4222-8222-222222222222";
		await signedOut();
		await openDialog();
		server.use(
			http.get("*/api/auth/get-session", async () => {
				await saveProtocol(P2, { name: "Late", description: "", targets: [], sources: [] });
				return HttpResponse.json(null);
			})
		);
		await confirm();
		expect(await screen.findByText(/the data on this device changed meanwhile/)).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await db.protocols.get(P2)).toBeDefined();
	});

	it.each([
		["can't be reached", () => HttpResponse.error()],
		["doesn't answer", () => delay("infinite")],
	])("#223: deletes nothing when the server %s: the session may go on", async (_, answer) => {
		await signedOut();
		await openDialog();
		server.use(http.get("*/api/auth/get-session", answer));
		await confirm();
		expect(
			await screen.findByText(
				/couldn't check whether you're still logged in/,
				{},
				{ timeout: 4500 }
			)
		).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it("#223: the confirmation closes for good when the device turns to guest mode in another tab", async () => {
		await signedOut();
		await openDialog();
		await act(() => setMode("guest"));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await act(() => setMode("account"));
		expect(await screen.findByRole("button", { name: "Clear this device" })).toBeVisible();
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("#223: after a log out that couldn't clear the device, the data can still be cleared", async () => {
		await signedInAccountPage();
		await db.outbox.clear();
		server.use(
			http.post("*/api/auth/sign-out", () => {
				answerSession(null);
				return HttpResponse.json({ success: true });
			})
		);
		const recover = failWrites(db.meta);
		await logOut();
		expect(await screen.findByText(/You're logged out, but this device/)).toBeVisible();
		recover();
		await openDialog();
		await confirm();
		await waitFor(async () => expect(await getMeta("accountId")).toBeUndefined());
	});
});

describe("Sign up", () => {
	it("pushes the device's own data, in account mode, and keeps the starter when the account is new", async () => {
		// What the account has first (#423), then only the device's own protocol: joining writes the starter after this sync
		fake.pull(0, page([], 0));
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		routeSync();
		let signedIn = false; // the session starts with the sign-up
		server.use(
			http.post("*/api/auth/sign-up/email", () => {
				signedIn = true;
				return HttpResponse.json({
					user: { id: "u1", name: "Ann", email: "a@example.com" },
					token: "t",
				});
			})
		);
		await renderAt(Account, { url: "/" });
		stop = startSync({
			userId: () => (signedIn ? "u1" : null),
			debounceMs: 60_000,
			intervalMs: 60_000,
		});
		await saveProtocol(P1, {
			name: "Mine",
			description: "",
			targets: [target("standard-arms", "arms")],
			sources: [],
		});

		await userEvent.click(screen.getByRole("button", { name: "Create account" }));
		await userEvent.type(screen.getByLabelText("Name"), "Ann");
		await userEvent.type(screen.getByLabelText("Email"), "a@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Register" }));

		await waitFor(() => expect(sentIds()).toEqual([P1]));
		await signInEnded();
		expect(await getMode()).toBe("account");
	});
});

describe("a start that can't join the session's account", () => {
	const bob = { id: "u2", name: "Bob" };
	const REPLACED = /the account in this browser changed in another tab/;
	/** The device holds Bob's data, and the start's first lookup still finds Ann's session; `next` answers the later ones. */
	const startOnBobsDevice = async (next) => {
		await startAccount();
		await setMeta("accountId", bob.id);
		let hasFoundAnn = false;
		const started = renderAt(Account, { url: "/", user: bob });
		server.use(
			http.get("*/api/auth/get-session", () => {
				if (hasFoundAnn) return next();
				hasFoundAnn = true;
				return HttpResponse.json({ user, session: { id: "s1" } });
			})
		);
		// `renderAt` waits for its own answer to be asked for, which never happens here
		void started;
		await waitFor(() => expect(hasFoundAnn).toBe(true));
	};
	const alert = () => screen.findByRole("alert");

	it("#253: says why when the device can't be written", async () => {
		failWrites(db.meta);
		await renderAt(Account, { url: "/", user });
		expect(await alert()).toHaveTextContent("disk full");
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
	});

	it("#253, A-4: without a session a failed read is only the page's to show", async () => {
		await startGuest();
		globalThis.expectedConsole.push(/read failed/); // React logs what the error boundaries catch
		const read = vi.spyOn(db.meta, "get").mockRejectedValue(new Error("read failed"));
		await renderShell("/account");
		expect((await screen.findAllByRole("button", { name: "Try again" })).length).toBeGreaterThan(0);
		expect(read).toHaveBeenCalledWith("mode");
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("#253, #222: says so when another tab has signed someone in since, and becomes theirs", async () => {
		vi.spyOn(globalThis, "confirm").mockReturnValue(true);
		await startOnBobsDevice(() => HttpResponse.json({ user: bob, session: { id: "s2" } }));
		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
		expect(await alert()).toHaveTextContent(REPLACED);
		expect(await getMeta("accountId")).toBe(bob.id);
	});

	it.each([
		["the session has ended since", () => HttpResponse.json(null), REPLACED],
		["the connection drops", () => HttpResponse.error(), /nothing was deleted/],
	])("#253: says so when %s, and keeps the data", async (_, next, text) => {
		vi.spyOn(globalThis, "confirm").mockReturnValue(true);
		await startOnBobsDevice(next);
		expect(await alert()).toHaveTextContent(text);
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
		expect(await getMeta("accountId")).toBe(bob.id);
		expect(await db.protocols.count()).toBe(1);
	});
});

describe("a start while the server can't be reached", () => {
	const start = () => renderAt(Account, { url: "/", user, isUnreachable: true });
	const backOnline = async (sessionUser) => {
		await flushIo();
		answerSession(sessionUser);
		globalThis.dispatchEvent(new Event("online"));
	};

	it("#225: signs in and sends what is unsent once the browser is back online, without a reload", async () => {
		await startAccount();
		await userData();
		takesFirstPush();
		routeSync();
		let userId = () => null;
		const Probe = () => {
			({ userId } = useAuth());
			return null;
		};
		stop = startSync({ userId: () => userId(), debounceMs: 60_000, intervalMs: 60_000 });
		await renderAt(Account, { url: "/", user, isUnreachable: true, Startup: Probe });
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
		expect(fake.requests).toEqual([]);

		await backOnline(user);
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
		await waitFor(async () => expect(await countPending()).toBe(0));
		expect(sentIds()).toContain(P1);
	});

	it("#225, #124: says so when the session turns out to have ended, and keeps the data", async () => {
		await startAccount();
		await userData();
		await start();
		expect(screen.queryByText(/session has expired/)).toBeNull(); // not known yet

		await backOnline(null);
		expect(await screen.findByText(/session has expired/)).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it("#225, #222: another account's session doesn't get the data, and the user is told", async () => {
		await startAccount();
		await userData();
		await start();
		await backOnline({ id: "u2", name: "Bob" });
		expect(await screen.findByText(/signed in to another account now/)).toBeVisible();
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
		expect(await getMeta("accountId")).toBe("u1");
	});

	it.each([
		["OK", true, "Log out"],
		["Cancel", false, "Log in"],
	])(
		"#321, #348: after a log in to another account, %s leaves no alert about the replaced session",
		async (_, agrees, next) => {
			await startAccount();
			await userData();
			await start();
			vi.spyOn(globalThis, "confirm").mockReturnValue(agrees);
			server.use(
				http.post("*/api/auth/sign-in/email", () =>
					HttpResponse.json({
						user: { id: "u2", name: "Bob", email: "b@example.com" },
						token: "t",
					})
				),
				http.post("*/api/auth/sign-out", () => HttpResponse.json({ success: true }))
			);
			await userEvent.click(screen.getByRole("button", { name: "Log in" }));
			await userEvent.type(screen.getByLabelText("Email"), "b@example.com");
			await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
			// The lookup answers before the log in starts
			await backOnline({ id: "u2", name: "Bob" });
			await screen.findByText(/signed in to another account now/);
			await userEvent.click(screen.getByRole("button", { name: "Login" }));
			// Queried again each time: the page starts over once the device is cleared
			await waitFor(() => expect(screen.getByRole("button", { name: next })).toBeVisible());
			await waitFor(() =>
				expect(screen.queryByText(/signed in to another account now/)).toBeNull()
			);
		}
	);

	describe("#345: a log in while a lookup is out", () => {
		/** Logs in with a lookup out, which is made again after the sign-in's answer. Returns every alert there was. */
		const logIn = async (answer, sessionUser) => {
			await startAccount();
			await userData();
			await start();
			const alerts = [];
			const seen = new globalThis.MutationObserver(() => {
				const text = globalThis.document.getElementById("alert")?.textContent;
				if (text && text !== alerts.at(-1)) alerts.push(text);
			});
			seen.observe(globalThis.document.body, {
				childList: true,
				subtree: true,
				characterData: true,
			});
			onTestFinished(() => seen.disconnect());
			await userEvent.click(screen.getByRole("button", { name: "Log in" }));
			await userEvent.type(screen.getByLabelText("Email"), "b@example.com");
			await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
			let asked = 0;
			server.use(
				http.get("*/api/auth/get-session", async () => {
					asked++;
					if (asked === 1) await delay("infinite");
					return HttpResponse.json(
						sessionUser ? { user: sessionUser, session: { id: "s2" } } : null
					);
				}),
				http.post("*/api/auth/sign-in/email", answer)
			);
			globalThis.dispatchEvent(new Event("online"));
			await waitFor(() => expect(asked).toBe(1));
			await userEvent.click(screen.getByRole("button", { name: "Login" }));
			await waitFor(() => expect(asked).toBeGreaterThan(1));
			return alerts;
		};

		it("that fails says why, and not that the session has ended", async () => {
			const alerts = await logIn(
				() => HttpResponse.json({ message: "Invalid email or password" }, { status: 401 }),
				null
			);
			await flushIo();
			expect(await screen.findByText("Invalid email or password")).toBeVisible();
			expect(alerts).toEqual([expect.stringMatching(/^Invalid email or password/)]);
		});

		it("to another account doesn't say that the tab has stopped syncing", async () => {
			vi.spyOn(globalThis, "confirm").mockReturnValue(true);
			const bob = { id: "u2", name: "Bob" };
			routeSync();
			const alerts = await logIn(
				() => HttpResponse.json({ user: { ...bob, email: "b@example.com" }, token: "t" }),
				bob
			);
			// Queried again each time: the page starts over once the device is cleared
			await waitFor(() =>
				expect(screen.getByRole("heading", { name: "Welcome, Bob" })).toBeVisible()
			);
			await flushIo();
			expect(alerts).toEqual([]);
		});
	});

	it.each([
		["has ended", 401, null, /session has expired/],
		["is another account's", 409, { id: "u2", name: "Bob" }, /signed in to another account now/],
	])(
		"#345, #222: a session that %s by the first sync after a log in is still reported",
		async (_, status, sessionUser, message) => {
			await startAccount();
			await userData();
			let userId = () => null;
			let refresh;
			const Probe = () => {
				({ userId, refresh } = useAuth());
				return null;
			};
			await renderAt(Account, { url: "/", user: null, Startup: Probe });
			stop = startSync({
				userId: () => userId(),
				onUnauthorized: () => refresh(),
				debounceMs: 60_000,
				intervalMs: 60_000,
			});
			server.use(
				http.post("*/api/auth/sign-in/email", () =>
					HttpResponse.json({ user: { ...user, email: "ann@example.com" }, token: "t" })
				),
				http.post("*/api/sync", () => {
					answerSession(sessionUser);
					return new HttpResponse(null, { status });
				})
			);
			await userEvent.click(screen.getByRole("button", { name: "Log in" }));
			await userEvent.type(screen.getByLabelText("Email"), "ann@example.com");
			await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
			await userEvent.click(screen.getByRole("button", { name: "Login" }));
			await waitFor(() => expect(alertText()).toMatch(message));
			await flushIo();
			expect(alertText()).toMatch(message);
		}
	);

	it("#225: signs in once the browser is back online, also while an earlier lookup hangs", async () => {
		await startAccount();
		await start();
		await flushIo();
		let asked = 0;
		server.use(
			http.get("*/api/auth/get-session", async () => {
				asked++;
				await delay("infinite");
			})
		);
		globalThis.dispatchEvent(new Event("online"));
		await waitFor(() => expect(asked).toBe(1));
		await backOnline(user);
		await waitFor(
			() => expect(screen.getByRole("heading", { name: "Welcome, Ann" })).toBeVisible(),
			{ timeout: 2000 }
		);
	});

	it("#297: opens with the device's data when the server takes too long, and signs in once it answers", async () => {
		await startAccount();
		await userData();
		const never = new Promise(() => {});
		await renderAt(Account, { url: "/", user, isUnreachable: never }); // until it has loaded
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
		await backOnline(user);
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
	});

	it("#423: a guest's start doesn't ask for a session, so it doesn't wait for the server", async () => {
		await startGuest();
		const asked = vi.fn(() => delay("infinite"));
		server.use(http.get("*/api/auth/get-session", asked));
		await renderAt(Account, { url: "/" });
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
		await flushIo();
		expect(asked).not.toHaveBeenCalled();
	});

	it("#297: gives up a lookup that hangs, and makes it again", async () => {
		await startAccount();
		const timeouts = [];
		vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
			const controller = new AbortController();
			timeouts.push({ ms, controller });
			return controller.signal;
		});
		await start();
		await flushIo();
		server.use(http.get("*/api/auth/get-session", () => delay("infinite")));
		const before = timeouts.length;
		globalThis.dispatchEvent(new Event("online"));
		await waitFor(() => expect(timeouts.length).toBe(before + 1));
		expect(timeouts.at(-1).ms).toBe(30_000);
		answerSession(user);
		timeouts.at(-1).controller.abort();
		await waitFor(
			() => expect(screen.getByRole("heading", { name: "Welcome, Ann" })).toBeVisible(),
			{ timeout: 7000 }
		);
	}, 10_000);

	it("#225: says only once that the session has ended", async () => {
		await startAccount();
		let refresh;
		let clearAlert;
		const Probe = () => {
			({ refresh } = useAuth());
			({ clearAlert } = useAlert());
			return null;
		};
		await renderAt(Account, { url: "/", isUnreachable: true, Startup: Probe });
		await backOnline(null);
		expect(await screen.findByText(/session has expired/)).toBeVisible();
		await act(async () => clearAlert());
		await act(refresh);
		expect(screen.queryByText(/session has expired/)).toBeNull();
	});

	it("#225: a user who chooses guest mode first isn't told that the session has ended", async () => {
		await startAccount();
		await start();
		await flushIo();
		answerSession(null); // back, but the browser says nothing
		await userEvent.click(screen.getByRole("button", { name: "Continue as guest" }));
		expect(await screen.findByRole("button", { name: "Leave guest mode" })).toBeVisible();
		await flushIo();
		expect(await getMode()).toBe("guest");
		expect(screen.queryByText(/session has expired/)).toBeNull();
	});

	it.each([
		["an empty device", undefined],
		["a device that holds the account's data", "u1"],
	])(
		"A-6, #297: guest mode chosen on %s while the server was slow holds at the next start, and nothing is sent",
		async (_, owner) => {
			const seen = record();
			await startGuest();
			if (owner) await setMeta("accountId", owner);
			await saveProtocol(P1, { name: "Guest's own", description: "", targets: [], sources: [] });
			await renderAt(Account, { url: "/", user });
			expect(await screen.findByRole("button", { name: "Leave guest mode" })).toBeVisible();
			await flushIo();
			expect(await getMode()).toBe("guest");
			expect(await getMeta("accountId")).toBe(owner);
			expect(seen).not.toContain("POST /api/sync");
			expect(screen.queryByRole("alert")).toBeNull();
		}
	);

	describe("Leave guest mode while the browser still has a session", () => {
		// The page is mounted anew when the device is emptied, so an element found just before is gone
		const startPage = () =>
			waitFor(() =>
				expect(screen.getByRole("button", { name: "Continue as guest" })).toBeVisible()
			);
		const leave = async () => {
			await startGuest();
			await renderAt(Account, { url: "/", user });
			await userEvent.click(await screen.findByRole("button", { name: "Leave guest mode" }));
			await userEvent.click(await screen.findByRole("button", { name: "Delete data and leave" }));
		};

		it("A-9: ends the session, so that the next start shows the start page and not the account", async () => {
			const account = Promise.withResolvers();
			server.use(
				http.post("*/api/auth/sign-out", ({ request }) => {
					account.resolve(request.headers.get(ACCOUNT_HEADER));
					answerSession(null);
					return HttpResponse.json({ success: true });
				})
			);
			await leave();
			expect(await account.promise).toBe("u1");
			await startPage();
			expect(await getMode()).toBeUndefined();
		});

		it("A-9, #423: leaves the session of a user who logs in in another tab meanwhile", async () => {
			await startGuest();
			await renderAt(Account, { url: "/", user });
			await userEvent.click(await screen.findByRole("button", { name: "Leave guest mode" }));
			const seen = record();
			server.use(
				http.get("*/api/auth/get-session", async () => {
					await setMode("account");
					return HttpResponse.json({ user, session: { id: "s2" } });
				})
			);
			await userEvent.click(await screen.findByRole("button", { name: "Delete data and leave" }));
			await waitFor(async () => expect(await getMode()).toBe("account"));
			await flushIo();
			expect(seen).not.toContain("POST /api/auth/sign-out");
		});

		it("A-9: deletes nothing when the session can't be ended", async () => {
			server.use(http.post("*/api/auth/sign-out", () => HttpResponse.error()));
			await leave();
			expect(await screen.findByText(/you're still logged in to an account/)).toBeVisible();
			expect(await getMode()).toBe("guest");
		});

		it("A-9: gives up ending a session when the server doesn't answer, and says so", async () => {
			const timeouts = [];
			vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
				const controller = new AbortController();
				timeouts.push({ ms, controller });
				return controller.signal;
			});
			server.use(http.post("*/api/auth/sign-out", () => delay("infinite")));
			await leave();
			await waitFor(() => expect(timeouts.at(-1).ms).toBe(3000));
			timeouts.at(-1).controller.abort();
			expect(await screen.findByText(/you're still logged in to an account/)).toBeVisible();
			expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
			expect(await getMode()).toBe("guest");
		});

		it("A-9: when another tab has logged in to another account meanwhile, says so and deletes nothing", async () => {
			server.use(
				http.post("*/api/auth/sign-out", () =>
					HttpResponse.json({ code: "CONFLICT", message: "Another account" }, { status: 409 })
				)
			);
			await leave();
			expect(await screen.findByText(/changed in another tab/)).toBeVisible();
			expect(await getMode()).toBe("guest");
		});

		it("A-9: a lookup from before that answers late doesn't sign in again", async () => {
			await renderAt(Account, { url: "/", isUnreachable: true });
			await flushIo(); // that lookup has failed, so it is made again after the choice too
			await userEvent.click(screen.getByRole("button", { name: "Continue as guest" }));
			await screen.findByRole("button", { name: "Leave guest mode" });
			const late = Promise.withResolvers();
			let asked = 0;
			server.use(
				http.get("*/api/auth/get-session", async () => {
					asked++;
					if (asked > 1) return HttpResponse.json(null);
					await late.promise;
					return HttpResponse.json({ user, session: { id: "s2" } });
				})
			);
			globalThis.dispatchEvent(new Event("online"));
			await waitFor(() => expect(asked).toBe(1));
			await userEvent.click(await screen.findByRole("button", { name: "Leave guest mode" }));
			await userEvent.click(await screen.findByRole("button", { name: "Delete data and leave" }));
			await startPage();
			await act(async () => {
				late.resolve();
				await flushIo();
			});
			expect(screen.getByRole("button", { name: "Continue as guest" })).toBeVisible();
			expect(await getMode()).toBeUndefined();
		});

		it("A-9: a guest without a connection can leave", async () => {
			server.use(http.get("*/api/auth/get-session", () => HttpResponse.error()));
			await startGuest();
			await renderAt(Account, { url: "/", isUnreachable: true });
			await userEvent.click(await screen.findByRole("button", { name: "Leave guest mode" }));
			await userEvent.click(await screen.findByRole("button", { name: "Delete data and leave" }));
			await startPage();
		});
	});

	it("#225: a start whose lookup fails after a sign-in leaves the user signed in", async () => {
		await startAccount();
		const first = Promise.withResolvers();
		let user1;
		let signIn;
		const Probe = () => {
			({ signIn, user: user1 } = useAuth());
			return null;
		};
		const rendered = renderAt(Account, {
			url: "/account",
			user,
			isUnreachable: first.promise,
			Startup: Probe,
		});
		await waitFor(() => expect(signIn).toBeDefined());
		server.use(
			http.post("*/api/auth/sign-in/email", () =>
				HttpResponse.json({ user: { ...user, email: "ann@example.com" }, token: "t" })
			)
		);
		await act(() => signIn({ email: "ann@example.com", password: "secret-pass-1" }));
		const seen = record();
		first.resolve();
		await rendered;
		await flushIo();
		expect(user1).toMatchObject(user);
		expect(seen).not.toContain("GET /api/auth/get-session"); // there is nothing left to find out
	});

	it("A-6, #423: guest mode chosen in another tab during the start holds, and the data goes to no account", async () => {
		const late = Promise.withResolvers();
		const asked = vi.fn();
		void renderAt(Account, { url: "/" });
		server.use(
			http.get("*/api/auth/get-session", async () => {
				asked();
				await late.promise;
				return HttpResponse.json({ user, session: { id: "s2" } });
			})
		);
		const seen = record();
		await waitFor(() => expect(asked).toHaveBeenCalled());
		await setMode("guest");
		await act(async () => {
			late.resolve();
			await flushIo();
		});
		expect(await screen.findByRole("button", { name: "Leave guest mode" })).toBeVisible();
		expect(await getMode()).toBe("guest");
		expect(await getMeta("accountId")).toBeUndefined();
		expect(seen).not.toContain("POST /api/sync");
	});

	it("#225, A-6: a guest's start never says that a session has ended", async () => {
		await startGuest();
		await start();
		const seen = record();
		await backOnline(null);
		await flushIo();
		expect(seen).toEqual([]);
		expect(screen.queryByText(/session has expired/)).toBeNull();
	});
});

// #124 and the account switch: the device remembers whose data it holds (meta.accountId)
describe("An expired session, and signing in as another user", () => {
	const EXPIRED = "Your session has expired. Sign in again to keep syncing.";

	// A device that joined account u1 and has a protocol; `pending` leaves its change unsent
	const joinedDevice = async ({ pending }) => {
		await startAccount();
		await setMeta("accountId", "u1");
		await userData();
		if (!pending) await db.outbox.clear();
	};

	const signInAs = async (id, name) => {
		let signedIn = false;
		const signOutRequests = [];
		server.use(
			http.post("*/api/auth/sign-in/email", () => {
				signedIn = true;
				answerSession({ id, name });
				return HttpResponse.json({ user: { id, name, email: `${id}@example.com` }, token: "t" });
			}),
			http.post("*/api/auth/sign-out", () => {
				signOutRequests.push(1);
				return HttpResponse.json({ success: true });
			})
		);
		await renderAt(Account, { url: "/" });
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		await userEvent.type(screen.getByLabelText("Email"), `${id}@example.com`);
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Login" }));
		return { userId: () => (signedIn ? "u1" : null), signOutRequests };
	};

	it("shows an alert, keeps the data and the outbox, and offers to sign in (#124)", async () => {
		await joinedDevice({ pending: true });
		await renderAt(Account, { url: "/" });

		expect(await screen.findByText(EXPIRED)).toBeVisible();
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await db.outbox.get(`protocol:${P1}`)).toBeDefined();
		expect(await getMode()).toBe("account");
	});

	it("shows no alert for a device that was never in account mode", async () => {
		await renderAt(Account, { url: "/" });
		expect(screen.queryByText(EXPIRED)).toBeNull();
	});

	it("signing in as the same user syncs what was pending, without clearing", async () => {
		await joinedDevice({ pending: true });
		takesFirstPush();
		routeSync();
		let signedIn = false;
		stop = startSync({
			userId: () => (signedIn ? "u1" : null),
			debounceMs: 60_000,
			intervalMs: 60_000,
		});
		server.use(
			http.post("*/api/auth/sign-in/email", () => {
				signedIn = true;
				return HttpResponse.json({
					user: { id: "u1", name: "Ann", email: "u1@example.com" },
					token: "t",
				});
			})
		);
		await renderAt(Account, { url: "/" });
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		await userEvent.type(screen.getByLabelText("Email"), "u1@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Login" }));

		await waitFor(() => expect(sentIds()).toContain(P1));
		await signInEnded();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
	});

	it("#348: signing in as another user, with nothing unsent: asks too, then clears the other account's data first", async () => {
		await joinedDevice({ pending: false });
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(true);
		await signInAs("u2", "Bob");

		await waitFor(async () => expect(await getMeta("accountId")).toBe("u2"));
		await signInEnded();
		expect(confirm).toHaveBeenCalledTimes(1);
		expect(confirm.mock.calls[0][0]).toMatch(
			/all entries and protocols on this device will be deleted/
		);
		expect(confirm.mock.calls[0][0]).toMatch(/Unsent changes: none/);
		expect(confirm.mock.calls[0][0]).toMatch(/may be the last copy/);
		expect(await db.protocols.get(P1)).toBeUndefined();
		expect((await db.protocols.toArray()).map((p) => p.id)).toEqual(["standard"]);
	});

	it("#348: Cancel with nothing unsent keeps the data, and signs the new session out", async () => {
		await joinedDevice({ pending: false });
		vi.spyOn(globalThis, "confirm").mockReturnValue(false);
		const { signOutRequests } = await signInAs("u2", "Bob");

		await waitFor(() => expect(signOutRequests).toHaveLength(1));
		await formClosed();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
	});

	it("#348: a new account on a guest's device with another account's data: asks, and Cancel says that the account exists", async () => {
		await joinedDevice({ pending: false });
		await setMode("guest");
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);
		server.use(
			http.post("*/api/auth/sign-up/email", () => {
				answerSession(u2);
				return HttpResponse.json({ user: { ...u2, email: "u2@example.com" }, token: "t" });
			}),
			http.post("*/api/auth/sign-out", () => HttpResponse.json({ success: true }))
		);
		await renderAt(Account, { url: "/" });
		await userEvent.click(await screen.findByRole("button", { name: "Create account" }));
		await userEvent.type(screen.getByLabelText("Name"), "Bob");
		await userEvent.type(screen.getByLabelText("Email"), "u2@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Register" }));

		expect(await screen.findByRole("button", { name: "Leave guest mode" })).toBeVisible();
		expect(screen.getByRole("alert")).toHaveTextContent(
			/account was created, but nothing was deleted/
		);
		expect(confirm.mock.calls[0][0]).toMatch(/also what was changed here as a guest/);
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMode()).toBe("guest");
	});

	it("#439: Cancel keeps the data of an account that is gone, to use as a guest", async () => {
		await joinedDevice({ pending: false });
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);
		const { signOutRequests } = await signInAs("u2", "Bob");
		await waitFor(() => expect(signOutRequests).toHaveLength(1));
		await formClosed();
		expect(confirm.mock.calls[0][0]).toMatch(/cancel, and continue as guest to use it/);

		await userEvent.click(await screen.findByRole("button", { name: "Continue as guest" }));
		await waitFor(async () => expect(await getMode()).toBe("guest"));
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	describe("a sign-in whose first sync ends after the user has gone on", () => {
		const signInSlowly = async () => {
			const firstSync = Promise.withResolvers();
			server.use(
				http.post("*/api/sync", async () => {
					await firstSync.promise;
					return new HttpResponse(null, { status: 500 });
				}),
				http.post("*/api/auth/sign-in/email", () => {
					answerSession(user);
					return HttpResponse.json({ user: { ...user, email: "a@example.com" }, token: "t" });
				}),
				http.post("*/api/auth/delete-user", () =>
					HttpResponse.json({ message: "Invalid password" }, { status: 400 })
				)
			);
			await renderAt(Account, { url: "/", Startup });
			await userEvent.click(await screen.findByRole("button", { name: "Log in" }));
			await userEvent.type(screen.getByLabelText("Email"), "a@example.com");
			await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
			await userEvent.click(screen.getByRole("button", { name: "Login" }));
			await screen.findByRole("heading", { name: /^Welcome/ });
			return firstSync;
		};

		it("#374: closes the log in form as soon as there is a user, before the first sync has ended", async () => {
			const firstSync = await signInSlowly();
			expect(screen.queryByRole("button", { name: "Login" })).toBeNull();
			expect(screen.getByRole("button", { name: "Log out" })).toBeVisible();
			firstSync.resolve();
			await signInEnded();
			expect(screen.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
		});

		it("#321: closes another signed-out form that was opened before the answer", async () => {
			const answer = Promise.withResolvers();
			server.use(
				http.post("*/api/auth/sign-in/email", async () => {
					await answer.promise;
					answerSession(user);
					return HttpResponse.json({ user: { ...user, email: "a@example.com" }, token: "t" });
				})
			);
			await renderAt(Account, { url: "/" });
			await userEvent.click(await screen.findByRole("button", { name: "Log in" }));
			await userEvent.type(screen.getByLabelText("Email"), "a@example.com");
			await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
			await userEvent.click(screen.getByRole("button", { name: "Login" }));
			await userEvent.click(screen.getByRole("button", { name: "Back" }));
			await userEvent.click(await screen.findByRole("button", { name: "Create account" }));
			answer.resolve();
			expect(await screen.findByRole("heading", { name: /^Welcome/ })).toBeVisible();
			expect(screen.queryByRole("button", { name: "Register" })).toBeNull();
			await signInEnded();
		});

		it("#374: closes the log in form opened after leaving the page and coming back", async () => {
			const answer = Promise.withResolvers();
			server.use(
				http.post("*/api/auth/sign-in/email", async () => {
					await answer.promise;
					answerSession(user);
					return HttpResponse.json({ user: { ...user, email: "a@example.com" }, token: "t" });
				})
			);
			const Pages = () => {
				const [isAway, setIsAway] = useState(false);
				return (
					<>
						<button onClick={() => setIsAway(!isAway)}>{isAway ? "Return" : "Leave"}</button>
						{!isAway && <Account />}
					</>
				);
			};
			await renderAt(Pages, { url: "/" });
			await userEvent.click(await screen.findByRole("button", { name: "Log in" }));
			await userEvent.type(screen.getByLabelText("Email"), "a@example.com");
			await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
			await userEvent.click(screen.getByRole("button", { name: "Login" }));
			await userEvent.click(screen.getByRole("button", { name: "Leave" }));
			await userEvent.click(screen.getByRole("button", { name: "Return" }));
			await userEvent.click(screen.getByRole("button", { name: "Log in" }));
			expect(screen.getByRole("button", { name: "Login" })).toBeVisible();
			answer.resolve();
			expect(await screen.findByRole("heading", { name: /^Welcome/ })).toBeVisible();
			expect(screen.queryByRole("button", { name: "Login" })).toBeNull();
			await signInEnded();
		});

		it("#321: leaves the form open and the newer alert there", async () => {
			const firstSync = await signInSlowly();
			await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
			await userEvent.type(screen.getByLabelText("Password"), "wrong");
			await userEvent.click(screen.getByRole("button", { name: "CLOSE ACCOUNT" }));
			expect(await screen.findByText("Invalid password")).toBeVisible();

			firstSync.resolve();
			await syncNow(); // ends after the first
			await act(flushIo);
			expect(screen.getByText("Invalid password")).toBeVisible();
			expect(screen.getByRole("button", { name: "CLOSE ACCOUNT" })).toBeVisible();
		});
	});

	it("#348: another user with unsent changes: asks with the count; Cancel signs the new session out and keeps the data", async () => {
		await joinedDevice({ pending: true });
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);
		const { signOutRequests } = await signInAs("u2", "Bob");

		await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
		expect(confirm.mock.calls[0][0]).toMatch(/Unsent changes: \d+\. They can't be recovered/);
		await waitFor(() => expect(signOutRequests).toHaveLength(1));
		await formClosed();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
		expect(screen.queryByRole("heading", { name: /Welcome/ })).toBeNull();
	});

	it("another user with unsent changes: OK clears them and joins the new account", async () => {
		await joinedDevice({ pending: true });
		vi.spyOn(globalThis, "confirm").mockReturnValue(true);
		await signInAs("u2", "Bob");

		await waitFor(async () => expect(await getMeta("accountId")).toBe("u2"));
		await signInEnded();
		expect(await db.protocols.get(P1)).toBeUndefined();
	});
});

// The app's wiring: the sync service gets its user from the auth context
const Startup = () => {
	const { userId, refresh } = useAuth();
	useEffect(() => startSync({ userId, onUnauthorized: refresh }), [userId, refresh]);
	return null;
};

const deviceOfU1 = async () => {
	await startAccount();
	await setMeta("accountId", "u1");
	await userData(); // an unsent protocol of u1
};
const u2 = { id: "u2", name: "Bob" };

// Review fix: the sync works only for the account whose data the device holds (meta.accountId === the session's user)
describe("data never crosses accounts", () => {
	it("ADR 0022: startup with another user's session: asks; Cancel signs the session out, keeps the data and pushes nothing", async () => {
		await deviceOfU1();
		routeSync();
		const signOut = [];
		server.use(
			http.post("*/api/auth/sign-out", () => {
				signOut.push(1);
				return HttpResponse.json({ success: true });
			})
		);
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);
		await renderAt(Account, { url: "/", user: u2, Startup });

		await waitFor(() => expect(signOut).toHaveLength(1));
		expect(confirm).toHaveBeenCalledTimes(1);
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
		// The page is signed out, so the sync service was not started for this session
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
		expect(fake.requests).toEqual([]);
	});

	it("ADR 0022: Cancel whose sign-out fails, then a reload: the session stays but nothing is pushed", async () => {
		await deviceOfU1();
		routeSync();
		server.use(http.post("*/api/auth/sign-out", () => HttpResponse.error()));
		vi.spyOn(globalThis, "confirm").mockReturnValue(false);
		const first = await renderAt(Account, { url: "/", user: u2, Startup });
		expect(await screen.findByText(/Couldn't sign out/)).toBeVisible();
		first.unmount();

		// A reload: the same session cookie, the same device
		await renderAt(Account, { url: "/", user: u2, Startup });
		await waitFor(() => expect(globalThis.confirm).toHaveBeenCalledTimes(2));
		expect(await screen.findByText(/Couldn't sign out/)).toBeVisible(); // abandoning the session has run to its end
		expect(fake.requests).toEqual([]);
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
	});

	it("a sync trigger between the sign-in and the clear pushes nothing of the previous account", async () => {
		await deviceOfU1();
		// Bob's account takes the starter and the settings that the clear wrote, once the device knows that it has none
		fake.pull(0, page([], 0));
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(2);
		routeSync();
		server.use(
			http.post("*/api/auth/sign-in/email", () => {
				answerSession(u2);
				return HttpResponse.json({ user: { ...u2, email: "u2@example.com" }, token: "t" });
			})
		);
		// The user is looking at the confirm: syncs are triggered meanwhile
		vi.spyOn(globalThis, "confirm").mockImplementation(() => {
			globalThis.dispatchEvent(new Event("online"));
			void syncNow();
			return true;
		});
		await renderAt(Account, { url: "/", Startup });
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		await userEvent.type(screen.getByLabelText("Email"), "u2@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Login" }));

		await waitFor(async () => expect(await getMeta("accountId")).toBe("u2"));
		// The clear starts the page over at once, so its form closes before the first sync
		await waitFor(() => expect(sentIds()).toEqual(["standard", "settings"]));
		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
	});
});

// Another tab signed in to another account: the browser's cookie is that session's, while this tab still works for u1
describe("the browser's session is another account's by now", () => {
	const CHANGED = "Nothing was done: the account in this browser changed in another tab.";
	const conflict = () =>
		HttpResponse.json(
			{ error: { code: "conflict", message: "This browser is signed in to another account now" } },
			{ status: 409 }
		);
	const expectKept = async () => {
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
		expect(await getMode()).toBe("account");
	};

	// Ann's page with the sync service running; everything was sent, and the cursor is 2
	const syncedPage = async () => {
		await startAccount();
		routeSync();
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(2);
		await renderAt(Account, { url: "/", user, Startup });
		await screen.findByRole("heading", { name: "Welcome, Ann" });
		await waitFor(async () => expect(await countPending()).toBe(0));
		await syncNow(); // behind the first run, so that has ended
	};

	it("#222: Log out ends nobody's session and clears nothing, and the tab is no longer signed in", async () => {
		await signedInAccountPage();
		await userData();
		await db.outbox.clear(); // everything was sent
		let account;
		answerSession(u2);
		server.use(
			http.post("*/api/auth/sign-out", ({ request }) => {
				account = request.headers.get(ACCOUNT_HEADER);
				return conflict();
			})
		);

		await logOut();

		expect(await screen.findByText(CHANGED)).toBeVisible();
		expect(account).toBe("u1");
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
		await expectKept();
	});

	it("#222: Log out doesn't ask about losing unsent changes when it can't go through", async () => {
		await signedInAccountPage();
		await userData();
		answerSession(u2);
		const seen = record();
		const confirm = vi.spyOn(globalThis, "confirm");

		await logOut();

		expect(await screen.findByText(CHANGED)).toBeVisible();
		expect(confirm).not.toHaveBeenCalled();
		expect(seen).not.toContain("POST /api/auth/sign-out");
		await expectKept();
	});

	it("#222: Log out ends no session when the device holds another account's data, and the tab becomes that user's", async () => {
		await signedInAccountPage();
		await userData();
		answerSession(u2);
		const seen = record();
		// Another tab's sign-in commits just before the click; this tab hasn't seen it
		const release = await holdWrites(() => setMeta("accountId", "u2"));

		await logOut();
		await release();

		expect(await screen.findByText(CHANGED)).toBeVisible();
		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
		expect(seen).not.toContain("POST /api/auth/sign-out");
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	// Another tab has cleared the device: it logged out, or it left guest mode while this session went on. The clear
	// commits just before the click, so this tab hasn't seen it
	const clearElsewhere = () =>
		holdWrites(async () => {
			await resetDevice(await readDevice(), "all");
			db.madeGeneration = undefined;
		});

	it.each([
		["is still active", user, () => HttpResponse.json({ success: true })],
		["has expired", null, () => HttpResponse.json({ message: "Unauthorized" }, { status: 401 })],
	])(
		"#222: Log out with the device cleared by another tab signs out on the server, whether the session %s",
		async (_, session, answer) => {
			await signedInAccountPage();
			answerSession(session);
			const seen = record();
			let account;
			server.use(
				http.post("*/api/auth/sign-out", ({ request }) => {
					account = request.headers.get(ACCOUNT_HEADER);
					return answer();
				})
			);
			const release = await clearElsewhere();

			await logOut();
			await release();

			await waitFor(() => expect(account).toBe("u1"));
			expect(seen).not.toContain("POST /api/sync");
			expect(await getMeta("accountId")).toBeUndefined();
			await waitFor(() => expect(screen.getByRole("button", { name: "Log in" })).toBeVisible());
			// Only what happened: not that nothing was done, nor that the session expired
			expect(await screen.findByRole("alert")).toHaveTextContent(/cleared in another tab/);
		}
	);

	it("#222, #36: Log out with the device cleared by another tab says so when the server can't be reached", async () => {
		await signedInAccountPage();
		server.use(
			http.get("*/api/auth/get-session", () => HttpResponse.error()),
			http.post("*/api/auth/sign-out", () => HttpResponse.error())
		);
		const release = await clearElsewhere();

		await logOut();
		await release();

		// Not `findByText`: the page starts over with the cleared device, and the alert with it
		await waitFor(() => expect(screen.getByText(/Couldn't sign out/)).toBeVisible());
		// The session may go on, so once the server answers the tab shows it, as a reload would
		answerSession(user);
		globalThis.dispatchEvent(new Event("online"));
		await waitFor(() =>
			expect(screen.getByRole("heading", { name: "Welcome, Ann" })).toBeVisible()
		);
	});

	it("#222: a sync refused after the session ended says nothing when the device is another account's by now", async () => {
		await syncedPage();
		fake.pull(2, async () => {
			await setMeta("accountId", "u2");
			return { status: 401, body: { error: { code: "unauthorized", message: "Not signed in" } } };
		});
		answerSession(null);
		globalThis.dispatchEvent(new Event("online"));

		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("#222: a declined sign-in ends the session of the user who just signed in, and no other", async () => {
		await deviceOfU1();
		const named = [];
		server.use(
			http.post("*/api/auth/sign-out", ({ request }) => {
				named.push(request.headers.get(ACCOUNT_HEADER));
				return conflict(); // another tab has signed in since
			})
		);
		vi.spyOn(globalThis, "confirm").mockReturnValue(false);
		await renderAt(Account, { url: "/", user: u2 });

		await waitFor(() => expect(named).toEqual(["u2"]));
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
		expect(screen.queryByRole("alert")).toBeNull();
		await expectKept();
	});

	it("#222: a tab that becomes another user's syncs for them, although its last sync was refused", async () => {
		await syncedPage();
		fake.pull(2, async () => {
			await setMeta("accountId", "u2"); // the other tab finishes signing in
			return { status: 409, body: { error: { code: "conflict", message: "Another account" } } };
		});
		answerSession(u2);
		globalThis.dispatchEvent(new Event("online"));

		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
		await waitFor(() => expect(fake.accounts.at(-1)).toBe("u2"));
		expect(screen.queryByText(/signed in to another account now/)).toBeNull();
	});

	it("#222: the Delete account form closes when the session expires", async () => {
		await syncedPage();
		await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
		fake.pull(2, {
			status: 401,
			body: { error: { code: "unauthorized", message: "Not signed in" } },
		});
		answerSession(null);
		globalThis.dispatchEvent(new Event("online"));

		expect(await screen.findByText(/session has expired/)).toBeVisible();
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
		expect(screen.queryByRole("button", { name: "CLOSE ACCOUNT" })).toBeNull();
	});

	it("#222: a refused Delete account can't be sent again for the user the tab now belongs to", async () => {
		await signedInAccountPage();
		await userData();
		const named = [];
		answerSession(u2);
		server.use(
			http.post("*/api/auth/delete-user", async ({ request }) => {
				named.push(request.headers.get(ACCOUNT_HEADER));
				await setMeta("accountId", "u2"); // another tab has signed in as Bob
				return conflict();
			})
		);

		await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "CLOSE ACCOUNT" }));

		expect(await screen.findByText(CHANGED)).toBeVisible();
		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
		expect(screen.queryByRole("button", { name: "CLOSE ACCOUNT" })).toBeNull();
		expect(named).toEqual(["u1"]);
	});

	it("#222: Delete account deletes nothing", async () => {
		await signedInAccountPage();
		await userData();
		answerSession(u2);
		server.use(http.post("*/api/auth/delete-user", conflict));

		await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "CLOSE ACCOUNT" }));

		expect(await screen.findByText(CHANGED)).toBeVisible();
		await expectKept();
	});

	it("#222: a refused sync keeps the data and the outbox, says why, and signs the tab out", async () => {
		await syncedPage();
		await userData();
		const pending = await countPending();
		answerSession(u2);
		fake.push(2, {
			status: 409,
			body: { error: { code: "conflict", message: "Another account" } },
		});
		globalThis.dispatchEvent(new Event("online"));

		expect(await screen.findByText(/signed in to another account now/)).toBeVisible();
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
		expect(await countPending()).toBe(pending);
		await expectKept();
	});
});

// What another tab does to the device while this one is open (#222). `db` plays both: the live queries see any change
describe("another tab changes the device's data", () => {
	const CLEARED = /The data on this device was cleared in another tab/;
	const clearedElsewhere = async () => {
		await clearDevice();
		db.madeGeneration = undefined; // not by this tab
	};

	it("#222: the alert about it stays when this tab's Log out finishes after it", async () => {
		await signedInAccountPage();
		await db.outbox.clear();
		const reached = Promise.withResolvers();
		const answer = Promise.withResolvers();
		server.use(
			http.post("*/api/auth/sign-out", async () => {
				reached.resolve();
				answerSession(null);
				await answer.promise;
				return HttpResponse.json({ success: true });
			})
		);
		await logOut();
		await reached.promise;
		await clearedElsewhere();
		expect(await screen.findByText(CLEARED)).toBeVisible();
		answer.resolve();
		await formClosed();
		await flushIo();
		expect(screen.getByText(CLEARED)).toBeVisible();
	});

	it("#222: when another user has signed in there, this tab becomes theirs and says what happened", async () => {
		await signedInAccountPage();
		answerSession(u2);
		await clearedElsewhere();
		await joinDevice("u2");

		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
		expect(screen.getByText(CLEARED)).toBeVisible();
	});

	const signOutAsAnn = () => http.post("*/api/auth/sign-out", answerLate);
	const deleteAnn = () => http.post("*/api/auth/delete-user", answerLate);
	let asked;
	let answer;
	const answerLate = async () => {
		asked.resolve();
		await answer.promise;
		return HttpResponse.json({ success: true });
	};
	it.each([
		// The answer deletes the browser's cookie, so in general nobody is signed in after it
		["Log out", signOutAsAnn, ({ signOut }) => signOut(), null],
		["Log out", signOutAsAnn, ({ signOut }) => signOut(), u2],
		["Delete account", deleteAnn, ({ deleteAccount }) => deleteAccount("secret-pass-1"), null],
	])(
		"#297: a %s that the server answers after another user has signed in there: the tab shows whose session it is by then",
		async (_, handler, act_, sessionAfter) => {
			asked = Promise.withResolvers();
			answer = Promise.withResolvers();
			let auth;
			const Probe = () => {
				auth = useAuth();
				return null;
			};
			await startAccount();
			await renderAt(Account, { url: "/", user, Startup: Probe });
			await screen.findByRole("heading", { name: "Welcome, Ann" });
			await db.outbox.clear();
			server.use(handler());

			const done = act_(auth);
			await asked.promise;
			answerSession(u2);
			await clearedElsewhere();
			await joinDevice("u2");
			expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
			answerSession(sessionAfter);
			await act(async () => {
				answer.resolve();
				await done;
			});
			await flushIo();
			if (sessionAfter) expect(screen.getByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
			else {
				expect(await screen.findByText(/session has expired/)).toBeVisible();
				expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
			}
			expect(await getMeta("accountId")).toBe("u2");
		}
	);

	it("#222: when it logged out there, this tab is logged out too, without the alert about an expired session", async () => {
		await signedInAccountPage();
		answerSession(null);
		await clearedElsewhere();

		expect(await screen.findByText(CLEARED)).toBeVisible();
		await waitFor(() =>
			expect(screen.getByRole("button", { name: "Continue as guest" })).toBeVisible()
		);
		expect(screen.queryByText(/session has expired/)).toBeNull();
	});

	it("#222: when a guest signed in there, this tab is signed in too, its log in form closes (#374), and no alert says the data was cleared", async () => {
		await startGuest();
		await renderAt(Account, { url: "/" });
		await userEvent.click(screen.getByRole("button", { name: "Leave guest mode" }));
		await screen.findByRole("alertdialog");
		await setMode("account"); // closes only the question, which no longer applies
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		answerSession(u2);
		await joinDevice("u2");

		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
		expect(screen.queryByRole("button", { name: "Login" })).toBeNull();
		expect(screen.queryByText(CLEARED)).toBeNull();
	});

	it("#222: Log out asks again about a change saved after the count; declining keeps the data", async () => {
		await signedInAccountPage();
		await db.outbox.clear();
		server.use(
			http.post("*/api/auth/sign-out", async () => {
				await userData(); // another tab saves while the session ends
				return HttpResponse.json({ success: true });
			})
		);
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);

		await logOut();

		await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
		expect(confirm.mock.calls[0][0]).toMatch(
			/^You're logged out, but 1 change saved in another tab hasn't been sent/
		);
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
		expect(await screen.findByText(/still on this device. Log in again/)).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
	});

	it("#222: Log out clears that change too when the user agrees", async () => {
		await signedInAccountPage();
		await db.outbox.clear();
		server.use(
			http.post("*/api/auth/sign-out", async () => {
				await userData();
				return HttpResponse.json({ success: true });
			})
		);
		vi.spyOn(globalThis, "confirm").mockReturnValue(true);

		await logOut();

		await waitFor(async () => expect(await db.protocols.get(P1)).toBeUndefined());
		expect(screen.queryByText(CLEARED)).toBeNull(); // this tab did it
	});

	it("#222: a sign-in whose session another tab has replaced meanwhile doesn't clear that user's data", async () => {
		vi.spyOn(globalThis, "confirm").mockReturnValue(true); // the question of #348
		await startAccount();
		await joinDevice("u1");
		await userData();
		await db.outbox.clear();
		await renderAt(Account, { url: "/" });
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		server.use(
			http.post("*/api/auth/sign-in/email", () => {
				answerSession(user); // the other tab signed in as u1 right after
				return HttpResponse.json({ user: { ...u2, email: "u2@example.com" }, token: "t" });
			})
		);
		await userEvent.type(screen.getByLabelText("Email"), "u2@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Login" }));

		expect(await screen.findByText(/Nothing was done/)).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
		expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
	});

	it("#222: while the server can't be reached, this tab has no user, so nothing is saved as theirs for the next one", async () => {
		await signedInAccountPage();
		server.use(http.get("*/api/auth/get-session", () => HttpResponse.error()));
		await clearedElsewhere();

		await screen.findByText(CLEARED);
		await waitFor(() => expect(screen.getByRole("button", { name: "Log in" })).toBeVisible());
		expect(screen.queryByRole("heading", { name: /Welcome/ })).toBeNull();

		// Bob signs in there, and the network is back here
		await joinDevice("u2");
		answerSession(u2);
		await flushIo();
		globalThis.dispatchEvent(new Event("online"));
		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
	});

	it("#222: when the session goes on after the clear, this tab joins the empty device to it, as a reload would", async () => {
		await signedInAccountPage();
		answerSession(user);
		await clearedElsewhere();

		await screen.findByText(CLEARED);
		await waitFor(() =>
			expect(screen.getByRole("heading", { name: "Welcome, Ann" })).toBeVisible()
		);
		expect(await getMeta("accountId")).toBe("u1");
		expect(await getMode()).toBe("account");
	});

	it("#222: a lookup that failed is made again as soon as the browser is back online", async () => {
		await signedInAccountPage();
		let failed = 0;
		server.use(
			http.get("*/api/auth/get-session", () => {
				failed++;
				return HttpResponse.error();
			})
		);
		await clearedElsewhere();
		await screen.findByText(CLEARED);
		await waitFor(() => expect(failed).toBe(1));
		await flushIo();
		answerSession(user);
		globalThis.dispatchEvent(new Event("online"));

		// Sooner than the timer would
		await waitFor(
			() => expect(screen.getByRole("heading", { name: "Welcome, Ann" })).toBeVisible(),
			{ timeout: 2000 }
		);
	});

	it("#222: a lookup that is overtaken by one that fails is still made again", async () => {
		await startAccount();
		let refresh;
		const Probe = () => {
			({ refresh } = useAuth());
			return null;
		};
		await renderAt(Account, { url: "/", user, Startup: Probe });
		await screen.findByRole("heading", { name: "Welcome, Ann" });
		const late = Promise.withResolvers();
		const first = Promise.withResolvers();
		server.use(
			http.get("*/api/auth/get-session", async () => {
				first.resolve();
				await late.promise;
				return HttpResponse.json(null);
			})
		);
		await setMeta("accountId", "u2"); // Bob signs in there
		await first.promise;
		server.use(http.get("*/api/auth/get-session", () => HttpResponse.error()));
		await act(refresh); // as after a refused sync
		late.resolve();
		await flushIo();
		answerSession(u2);
		globalThis.dispatchEvent(new Event("online"));

		expect(
			await screen.findByRole("heading", { name: "Welcome, Bob" }, { timeout: 2000 })
		).toBeVisible();
	});

	it("#222: a session lookup that answers late doesn't undo a newer one", async () => {
		await signedInAccountPage();
		const late = Promise.withResolvers();
		const first = Promise.withResolvers();
		server.use(
			http.get(
				"*/api/auth/get-session",
				async () => {
					first.resolve();
					await late.promise;
					return HttpResponse.json(null);
				},
				{ once: true }
			)
		);
		await clearedElsewhere();
		await first.promise;
		// Behind the held one, which answers only once
		server.use(
			http.get("*/api/auth/get-session", () =>
				HttpResponse.json({ user: u2, session: { id: "s2" } })
			)
		);
		await joinDevice("u2");
		await screen.findByRole("heading", { name: "Welcome, Bob" });
		late.resolve();
		await flushIo();
		await flushIo();

		expect(screen.getByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
		expect(screen.queryByText(/session has expired/)).toBeNull();
	});

	it("#222: Log out also clears the device when another tab signed the same user in again meanwhile", async () => {
		await signedInAccountPage();
		await db.outbox.clear();
		server.use(
			http.post("*/api/auth/sign-out", async () => {
				await clearedElsewhere();
				await joinDevice("u1");
				return HttpResponse.json({ success: true });
			})
		);
		answerSession(null);
		vi.spyOn(globalThis, "confirm").mockReturnValue(true);

		await logOut();

		await waitFor(async () => expect(await getMeta("accountId")).toBeUndefined());
		await waitFor(() => expect(screen.getByRole("button", { name: "Log in" })).toBeVisible());
	});

	describe("Continue as guest, on a device that holds an account's data", () => {
		const signedOutPage = async () => {
			await startAccount();
			await joinDevice("u1");
			await renderAt(Account, { url: "/" });
		};
		const skip = () => userEvent.click(screen.getByRole("button", { name: "Continue as guest" }));

		it("#222: signs in instead when another tab has signed that user in again, so their sync goes on", async () => {
			await signedOutPage();
			answerSession(user);
			await skip();

			expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
			expect(await getMode()).toBe("account");
		});

		it("#222: a double click signs in too", async () => {
			await signedOutPage();
			server.use(
				http.get("*/api/auth/get-session", async () => {
					await delay(50);
					return HttpResponse.json({ user, session: { id: "s2" } });
				})
			);
			await userEvent.dblClick(screen.getByRole("button", { name: "Continue as guest" }));

			expect(await screen.findByRole("heading", { name: "Welcome, Ann" })).toBeVisible();
			await flushIo();
			expect(await getMode()).toBe("account");
		});

		it("#222: a lookup made again later doesn't sign in over the guest mode chosen meanwhile", async () => {
			await signedInAccountPage();
			server.use(http.get("*/api/auth/get-session", () => HttpResponse.error()));
			await clearedElsewhere();
			await joinDevice("u2");
			await screen.findByText(CLEARED);
			await waitFor(() => expect(screen.getByRole("button", { name: "Log in" })).toBeVisible());
			await flushIo();
			await skip();
			await waitFor(async () => expect(await getMode()).toBe("guest"));
			let asked = 0;
			server.use(
				http.get("*/api/auth/get-session", () => {
					asked++;
					return HttpResponse.json({ user: u2, session: { id: "s2" } });
				})
			);
			globalThis.dispatchEvent(new Event("online"));
			await waitFor(() => expect(asked).toBeGreaterThan(0));
			await flushIo();

			expect(screen.queryByRole("heading", { name: /Welcome/ })).toBeNull();
			expect(await screen.findByRole("button", { name: "Leave guest mode" })).toBeVisible();
		});

		it.each([
			["there is no session", () => HttpResponse.json(null)],
			["the server can't be reached", () => HttpResponse.error()],
			["the server doesn't answer", () => delay("infinite")],
		])("#222: starts guest mode when %s", async (_, answer) => {
			await signedOutPage();
			server.use(http.get("*/api/auth/get-session", answer));
			await skip();

			await waitFor(async () => expect(await getMode()).toBe("guest"), { timeout: 4500 });
		});

		it("#222: changes nothing when another user has signed in meanwhile, and the tab becomes theirs", async () => {
			await signedOutPage();
			answerSession(u2);
			server.use(
				http.get(
					"*/api/auth/get-session",
					async () => {
						await clearedElsewhere();
						await joinDevice("u2");
						return HttpResponse.error();
					},
					{ once: true }
				)
			);
			await skip();

			await waitFor(() =>
				expect(screen.getByText(/Nothing was done|cleared in another tab/)).toBeVisible()
			);
			await flushIo();
			expect(await getMode()).toBe("account");
			await waitFor(() =>
				expect(screen.getByRole("heading", { name: "Welcome, Bob" })).toBeVisible()
			);
		});
	});
});
