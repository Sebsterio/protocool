// The sync status icon. No page shows it until #294 decides where it goes, so these tests render it on its own.
import { db } from "@/data/db.ts";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MiniSpinner } from "@/containers/tracker/components/mini-spinner";

import { renderAt } from "./render.jsx";
import { startGuest } from "./seed.js";

describe("Sync status icon", () => {
	it("#294: says that sync is off in guest mode", async () => {
		await startGuest();
		await renderAt(MiniSpinner);
		expect(await screen.findByAltText("Sync disabled")).toBeVisible();
	});

	it("#294: says how many changes the server refused", async () => {
		await startGuest();
		await db.outbox.update("protocol:standard", { rejected: true });
		await db.meta.put({ key: "mode", value: "account" }); // an account device: the icon isn't "Sync disabled"
		await renderAt(MiniSpinner);
		expect(await screen.findByAltText("1 change couldn't be sent")).toBeVisible();
	});
});
