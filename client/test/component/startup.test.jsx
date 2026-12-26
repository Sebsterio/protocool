// The app's startup work (containers/app): a failed local write is reported, not dropped (ADR 0034 section 5).
import { AlertProvider } from "@/contexts/alert";
import { DeviceBoundary, WAITING_MS } from "@/contexts/device";
import { db } from "@/data/db.ts";
import { render, screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import AppContainer from "@/containers/app";
import DataWaiting from "@/containers/app/data-waiting";
import { getIconSet } from "@/containers/icon-set";

import { renderAt } from "./render.jsx";
import { startAccount, user } from "./seed.js";
import { server } from "./server.js";
import { failWrites } from "./writes.js";

describe("App startup", () => {
	it("A-16, A-17, A-32: loads the icons that nothing shows yet, too", async () => {
		await renderAt(AppContainer, { url: "/", path: "*" });
		const icons = () => getIconSet({ iconStyle: "silhouette", targetIcons: "male" });
		await waitFor(() => expect(icons().keys).toContain("squat"));
	});

	it("#213: shows the reason when saving the starter protocol fails", async () => {
		failWrites(db.protocols);
		await renderAt(AppContainer, { url: "/", path: "*" });
		expect((await screen.findAllByText(/disk full/))[0]).toBeVisible();
		expect(await db.protocols.count()).toBe(0);
	});

	it("A-4, #222: shows a message with the reason, not a blank page, when the database can't be opened", async () => {
		db.close();
		const open = vi.spyOn(globalThis.indexedDB, "open").mockImplementation(() => {
			throw new DOMException("storage is broken", "SecurityError");
		});
		onTestFinished(() => {
			open.mockRestore();
			return db.open();
		});
		await db.open().catch(() => undefined); // as the first read does
		await renderAt(AppContainer, { url: "/", path: "*" });

		expect(
			await screen.findByRole("heading", { name: "Protocool can't open its data" })
		).toBeVisible();
		expect(screen.getByText(/^The reason: .*storage is broken$/)).toBeVisible();
		expect(screen.getByRole("link", { name: "Try again" })).toBeVisible();
	});

	it("A-4: says what to do while a suspended tab keeps the database from opening, and then shows the app", async () => {
		db.close();
		// Nothing comes back, not even `blocked`, until that tab is gone
		const { promise: isGone, resolve: closeTab } = Promise.withResolvers();
		const open = db.open.bind(db);
		vi.spyOn(db, "open").mockImplementation(() => isGone.then(open));
		for (const method of ["get", "bulkGet"]) {
			const read = db.meta[method].bind(db.meta);
			vi.spyOn(db.meta, method).mockImplementation((key) =>
				isGone.then(open).then(() => read(key))
			);
		}

		render(
			<DeviceBoundary waiting={<DataWaiting />} unopened={() => "unopened"}>
				the app
			</DeviceBoundary>,
			{ wrapper: AlertProvider }
		);
		const title = { name: "Close Protocool's other tabs" };
		expect(await screen.findByRole("heading", title, { timeout: WAITING_MS + 2000 })).toBeVisible();
		closeTab();
		expect(await screen.findByText("the app")).toBeVisible();
		expect(screen.queryByRole("heading", title)).toBeNull();
	}, 15_000);

	it("#423: a sync that is refused although the user is still signed in starts again, but not at once a second time", async () => {
		await startAccount();
		let syncs = 0;
		server.use(
			http.post("*/api/sync", () => {
				syncs += 1;
				return new HttpResponse(null, { status: 401 });
			})
		);
		await renderAt(AppContainer, { url: "/", path: "*", user });
		await waitFor(() => expect(syncs).toBe(2));
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(syncs).toBe(2);
	});
});
