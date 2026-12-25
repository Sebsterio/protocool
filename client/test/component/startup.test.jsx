// The app's startup work (containers/app): a failed local write is reported, not dropped (ADR 0034 section 5).
import { db } from "@/data/db.ts";
import { screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import AppContainer from "@/containers/app";

import { renderAt } from "./render.jsx";
import { startAccount, user } from "./seed.js";
import { server } from "./server.js";
import { failWrites } from "./writes.js";

describe("App startup", () => {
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
