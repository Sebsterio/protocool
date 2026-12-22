// Signing in and out, and deleting the account, with the local data (the successors of the Redux logout and
// closeAccount thunk tests: #36 sign-out failures, #44 absolute paths, the delete flow).
import { useAuth } from "@/contexts/auth";
import { db } from "@/data/db.ts";
import { joinDevice } from "@/data/local-data.ts";
import { countPending, getMeta, getMode, setMeta, setMode } from "@/data/meta.ts";
import { pauseSync, resumeSync, startSync, syncNow } from "@/sync/sync-service.ts";
import { ACCOUNT_HEADER } from "@app/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import Account from "@/containers/account";

import { clearDevice } from "../unit/support/clear-device.ts";
import { scriptedSync, storedFrom } from "../unit/support/fake-sync-server.ts";
import { saveProtocol } from "../unit/support/save-protocol.ts";

import { renderAt } from "./render.jsx";
import { startAccount, startGuest, target, user } from "./seed.js";
import { server } from "./server.js";
import { holdWrites } from "./writes.js";

const P1 = "11111111-1111-4111-8111-111111111111";
// A sign-in or sign-up runs on after its visible effect (the sync, the starter protocol); a test must not end before the
// form closes, or the flow hits the next test's closed database and shows an alert after the environment is gone.
const formClosed = () => screen.findByRole("button", { name: /^Log (in|out)$/ });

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
	await renderAt(Account, { url: "/account", user });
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
		// Back on the choices
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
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
			rejected: true,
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
});

describe("Sign up", () => {
	it("pushes the device's own data, in account mode, and keeps the starter when the account is new", async () => {
		// Only the device's own protocol: joining writes the starter after this first sync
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
		await renderAt(Account, { url: "/account" });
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
		await formClosed();
		expect(await getMode()).toBe("account");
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
		await renderAt(Account, { url: "/account" });
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		await userEvent.type(screen.getByLabelText("Email"), `${id}@example.com`);
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Login" }));
		return { userId: () => (signedIn ? "u1" : null), signOutRequests };
	};

	it("shows an alert, keeps the data and the outbox, and offers to sign in (#124)", async () => {
		await joinedDevice({ pending: true });
		await renderAt(Account, { url: "/account" });

		expect(await screen.findByText(EXPIRED)).toBeVisible();
		expect(screen.getByRole("button", { name: "Log in" })).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await db.outbox.get(`protocol:${P1}`)).toBeDefined();
		expect(await getMode()).toBe("account");
	});

	it("shows no alert for a device that was never in account mode", async () => {
		await renderAt(Account, { url: "/account" });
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
		await renderAt(Account, { url: "/account" });
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		await userEvent.type(screen.getByLabelText("Email"), "u1@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Login" }));

		await waitFor(() => expect(sentIds()).toContain(P1));
		await formClosed();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
	});

	it("signing in as another user, with nothing unsent: clears the previous account's data first", async () => {
		await joinedDevice({ pending: false });
		const confirm = vi.spyOn(globalThis, "confirm");
		await signInAs("u2", "Bob");

		await waitFor(async () => expect(await getMeta("accountId")).toBe("u2"));
		await formClosed();
		expect(confirm).not.toHaveBeenCalled();
		expect(await db.protocols.get(P1)).toBeUndefined();
		expect((await db.protocols.toArray()).map((p) => p.id)).toEqual(["standard"]);
	});

	it("another user with unsent changes: asks with the count; Cancel signs the new session out and keeps the data", async () => {
		await joinedDevice({ pending: true });
		const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);
		const { signOutRequests } = await signInAs("u2", "Bob");

		await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
		expect(confirm.mock.calls[0][0]).toMatch(
			/^\d+ changes? from the previous account (hasn't|haven't) been sent and will be lost/
		);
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
		await formClosed();
		expect(await db.protocols.get(P1)).toBeUndefined();
	});
});

// The app's wiring: the sync service gets its user from the auth context
const Startup = () => {
	const { userId, refresh } = useAuth();
	useEffect(() => startSync({ userId, onUnauthorized: refresh }), [userId, refresh]);
	return null;
};

// Review fix: the sync works only for the account whose data the device holds (meta.accountId === the session's user)
describe("data never crosses accounts", () => {
	const deviceOfU1 = async () => {
		await startAccount();
		await setMeta("accountId", "u1");
		await userData(); // an unsent protocol of u1
	};
	const u2 = { id: "u2", name: "Bob" };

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
		await renderAt(Account, { url: "/account", user: u2, Startup });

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
		const first = await renderAt(Account, { url: "/account", user: u2, Startup });
		expect(await screen.findByText(/Couldn't sign out/)).toBeVisible();
		first.unmount();

		// A reload: the same session cookie, the same device
		await renderAt(Account, { url: "/account", user: u2, Startup });
		await waitFor(() => expect(globalThis.confirm).toHaveBeenCalledTimes(2));
		expect(await screen.findByText(/Couldn't sign out/)).toBeVisible(); // abandoning the session has run to its end
		expect(fake.requests).toEqual([]);
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
	});

	it("a sync trigger between the sign-in and the clear pushes nothing of the previous account", async () => {
		await deviceOfU1();
		// Bob's account takes the starter and the settings that the clear wrote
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
		await renderAt(Account, { url: "/account", Startup });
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

	it("#222: Log out ends nobody's session and clears nothing, and the tab is no longer signed in", async () => {
		await signedInAccountPage();
		await userData();
		vi.spyOn(globalThis, "confirm").mockReturnValue(true);
		let account;
		answerSession({ id: "u2", name: "Bob" });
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

	it("#222: Log out sends nothing when the device holds another account's data", async () => {
		await signedInAccountPage();
		await userData();
		const seen = record();
		// Another tab's sign-in commits just before the click; this tab hasn't seen it
		const release = await holdWrites(() => setMeta("accountId", "u2"));

		await logOut();
		await release();

		expect(await screen.findByText(CHANGED)).toBeVisible();
		expect(seen).not.toContain("POST /api/auth/sign-out");
		expect(await db.protocols.get(P1)).toBeDefined();
	});

	it("#222: Delete account deletes nothing", async () => {
		await signedInAccountPage();
		await userData();
		answerSession({ id: "u2", name: "Bob" });
		server.use(http.post("*/api/auth/delete-user", conflict));

		await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "CLOSE ACCOUNT" }));

		expect(await screen.findByText(CHANGED)).toBeVisible();
		await expectKept();
	});

	it("#222: a refused sync keeps the data and the outbox, says why, and signs the tab out", async () => {
		await startAccount();
		await renderAt(Account, { url: "/account", user, Startup });
		await screen.findByRole("heading", { name: "Welcome, Ann" });
		await userData();
		const pending = await countPending();
		answerSession({ id: "u2", name: "Bob" });
		fake.push(0, {
			status: 409,
			body: { error: { code: "conflict", message: "Another account" } },
		});
		routeSync();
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
	const bob = { id: "u2", name: "Bob" };

	it("#222: when another user has signed in there, this tab becomes theirs and says what happened", async () => {
		await signedInAccountPage();
		answerSession(bob);
		await clearedElsewhere();
		await joinDevice("u2");

		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
		expect(screen.getByText(CLEARED)).toBeVisible();
	});

	it("#222: when it logged out there, this tab is logged out too, without the alert about an expired session", async () => {
		await signedInAccountPage();
		answerSession(null);
		await clearedElsewhere();

		expect(await screen.findByRole("button", { name: "Continue as guest" })).toBeVisible();
		expect(await screen.findByText(CLEARED)).toBeVisible();
		expect(screen.queryByText(/session has expired/)).toBeNull();
	});

	it("#222: when a guest signed in there, this tab is signed in too and nothing open is closed", async () => {
		await startGuest();
		await renderAt(Account, { url: "/account" });
		await userEvent.click(screen.getByRole("button", { name: "Leave guest mode" }));
		await screen.findByRole("alertdialog");
		await setMode("account"); // closes only the question, which no longer applies
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		answerSession(bob);
		await joinDevice("u2");
		await userEvent.click(screen.getByRole("button", { name: "Back" }));

		expect(await screen.findByRole("heading", { name: "Welcome, Bob" })).toBeVisible();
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
		expect(confirm.mock.calls[0][0]).toMatch(/^1 change hasn't been sent/);
		expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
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
		await startAccount();
		await joinDevice("u1");
		await userData();
		await db.outbox.clear();
		await renderAt(Account, { url: "/account" });
		await userEvent.click(screen.getByRole("button", { name: "Log in" }));
		server.use(
			http.post("*/api/auth/sign-in/email", () => {
				answerSession(user); // the other tab signed in as u1 right after
				return HttpResponse.json({ user: { ...bob, email: "u2@example.com" }, token: "t" });
			})
		);
		await userEvent.type(screen.getByLabelText("Email"), "u2@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "secret-pass-1");
		await userEvent.click(screen.getByRole("button", { name: "Login" }));

		expect(await screen.findByText(/Nothing was done/)).toBeVisible();
		expect(await db.protocols.get(P1)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u1");
	});
});
