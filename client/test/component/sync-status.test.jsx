// The sync status over the tracker's corner (T-11), on the Tracker page. Which state shows when: unit/sync-state.test.js.
import { db } from "@/data/db.ts";
import { pauseSync, resumeSync, startSync } from "@/sync/sync-service.ts";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import Tracker from "@/containers/tracker";

import { scriptedSync, storedFrom } from "../unit/support/fake-sync-server.ts";

import { renderAt, renderShell } from "./render.jsx";
import { startAccount, startGuest, user } from "./seed.js";
import { server } from "./server.js";

const fake = scriptedSync();

let stop;
afterEach(async () => {
	stop?.();
	stop = undefined;
	// Wait for the last run: a later request would reach the next test's script
	await pauseSync();
	resumeSync();
});

const status = (name) => screen.findByRole("button", { name: `Sync status: ${name}` });
const renderTracker = (session = null) => renderAt(Tracker, { url: "/", user: session });

/**
 * Starts the sync and waits for its first run. The sync's state outlives a test, so until then the page can still show
 * the "Not syncing" of an earlier one.
 */
const startAndSync = async () => {
	stop = startSync({ userId: () => user.id, debounceMs: 60_000, intervalMs: 60_000 });
	await pauseSync();
	resumeSync();
};

describe("Sync status", () => {
	it("T-11: in guest mode it says that sync is off and offers no Sync now", async () => {
		await startGuest();
		await renderTracker();
		const button = await status("Sync is off");
		expect(button).toHaveAttribute("aria-expanded", "false");
		await userEvent.click(button);
		expect(button).toHaveAttribute("aria-expanded", "true");
		expect(screen.getByText("In guest mode your data stays on this device.")).toBeVisible();
		expect(screen.queryByRole("button", { name: "Sync now" })).toBeNull();
	});

	it("T-11: says how many changes the server refused", async () => {
		await startAccount();
		await db.outbox.clear();
		await db.outbox.put({ key: "protocol:standard", hlc: "x", rejected: true });
		await renderTracker(user);
		expect(await status("1 change couldn't be sent")).toBeVisible();
	});

	it("T-11: shows a failed sync, and Sync now sends the changes", async () => {
		await startAccount();
		const unsent = await db.outbox.count();
		expect(unsent).toBeGreaterThan(0);
		server.use(http.post("*/api/sync", fake.handle));
		fake.push(0, "network error"); // the run on start
		fake.push(0, "network error"); // the one the session lookup queues
		stop = startSync({ userId: () => user.id, debounceMs: 60_000, intervalMs: 60_000 });
		await renderTracker(user);
		await userEvent.click(
			await status(`${unsent} ${unsent === 1 ? "change" : "changes"} not sent yet`)
		);

		await waitFor(() => expect(fake.requests).toHaveLength(2));
		await pauseSync();
		resumeSync();
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(unsent);
		await userEvent.click(screen.getByRole("button", { name: "Sync now" }));
		expect(await status("All changes synced")).toBeVisible();
		expect(await screen.findByRole("button", { name: "Sync now" })).toHaveFocus();
	});

	it("T-11: without a session it doesn't say synced, and Sync now looks the session up again", async () => {
		await startAccount();
		await db.outbox.clear();
		await renderTracker();
		await userEvent.click(await status("Not syncing"));
		server.use(
			http.get("*/api/auth/get-session", () => HttpResponse.json({ user, session: { id: "s1" } }))
		);
		await userEvent.click(screen.getByRole("button", { name: "Sync now" }));
		expect(await status("All changes synced")).toBeVisible();
	});

	it("T-11: after a 401 it doesn't claim to be sending, also when the session can't be looked up", async () => {
		await startAccount();
		server.use(http.post("*/api/sync", fake.handle));
		const refused = { status: 401, body: { error: { code: "unauthorized", message: "Refused" } } };
		fake.push(0, refused);
		await renderTracker(user);
		// As the app starts it, with a session lookup that fails: the user stays
		await startAndSync();
		expect(await status("Not syncing")).toBeVisible();
	});

	it("T-11: Sync now never says that all is synced when the server turns it away again", async () => {
		await startAccount();
		await db.outbox.clear();
		server.use(http.post("*/api/sync", fake.handle));
		const refused = { status: 401, body: { error: { code: "unauthorized", message: "Refused" } } };
		fake.pull(0, refused);
		await renderTracker(user);
		await startAndSync();
		const button = await status("Not syncing");
		await userEvent.click(button);

		const names = [];
		const observer = new globalThis.MutationObserver(() =>
			names.push(button.getAttribute("aria-label"))
		);
		observer.observe(button, { attributeFilter: ["aria-label"] });
		fake.pull(0, refused);
		await userEvent.click(screen.getByRole("button", { name: "Sync now" }));
		await waitFor(() => expect(fake.requests).toHaveLength(2));
		await screen.findByRole("button", { name: "Sync now" });
		observer.disconnect();
		expect(names).toEqual(["Sync status: Syncing", "Sync status: Not syncing"]);
	});

	it("T-11: Tab goes from the button into the panel; moving on to the grid closes it", async () => {
		await startGuest();
		await db.meta.put({ key: "mode", value: "account" });
		await renderTracker();
		const button = await status("Not syncing");
		await userEvent.click(button);
		await userEvent.tab();
		expect(screen.getByRole("button", { name: "Sync now" })).toHaveFocus();
		expect(button).toHaveAttribute("aria-expanded", "true");
		await userEvent.tab({ shift: true });
		await userEvent.tab({ shift: true });
		expect(button).not.toHaveFocus();
		expect(button).toHaveAttribute("aria-expanded", "false");
	});

	it("T-11: a click on the panel's text keeps it open, and Escape still closes it", async () => {
		await startGuest();
		await renderShell("/"); // with <main>, which takes the focus of a click on plain text
		const button = await status("Sync is off");
		await userEvent.click(button);
		await userEvent.click(screen.getByText("In guest mode your data stays on this device."));
		expect(button).toHaveAttribute("aria-expanded", "true");
		await userEvent.keyboard("{Escape}");
		expect(button).toHaveAttribute("aria-expanded", "false");
	});

	it("T-11: Escape and a click outside close the panel; Escape returns the focus", async () => {
		await startGuest();
		await renderTracker();
		const button = await status("Sync is off");
		await userEvent.click(button);
		await userEvent.keyboard("{Escape}");
		expect(button).toHaveAttribute("aria-expanded", "false");
		expect(button).toHaveFocus();
		await userEvent.click(button);
		await userEvent.click(screen.getByRole("region", { name: "Tracker table" }));
		expect(button).toHaveAttribute("aria-expanded", "false");
	});
});
