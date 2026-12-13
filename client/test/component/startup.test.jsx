// The app's startup work (containers/app): a failed local write is reported, not dropped (ADR 0034 section 5).
import { db } from "@/data/db.ts";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import AppContainer from "@/containers/app";

import { renderAt } from "./render.jsx";
import { failWrites } from "./writes.js";

describe("App startup", () => {
	it("#213: shows the reason when saving the starter protocol fails", async () => {
		failWrites(db.protocols);
		await renderAt(AppContainer, { url: "/", path: "*" });
		expect((await screen.findAllByText(/disk full/))[0]).toBeVisible();
		expect(await db.protocols.count()).toBe(0);
	});
});
