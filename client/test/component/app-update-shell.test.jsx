// Where the offer of a new version and the look for one sit in the app (A-17). How they work: app-update.test.jsx.
import { screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { checkForUpdate } from "@/utils/service-worker";

import { renderShell } from "./render.jsx";
import { startGuest } from "./seed.js";

let sync;
vi.mock("@/sync/sync-service", async (importOriginal) => ({
	...(await importOriginal()),
	useSyncStatus: () => {
		if (!sync) throw new Error("The database is gone");
		return sync;
	},
}));
vi.mock("@/utils/service-worker", () => ({
	checkForUpdate: vi.fn(),
	dismissUpdate: () => {},
	acceptUpdate: () => {},
	updateStore: { subscribe: () => () => {}, getSnapshot: () => true },
}));

const showStatistics = async () => {
	await startGuest();
	await renderShell("/statistics");
	expect(screen.getByText("A new version of the app is ready.")).toBeVisible();
};

it("A-17: the app offers a new version, and looks for one after a failed sync", async () => {
	sync = { status: "error", rejected: 0 };
	await showStatistics();
	await waitFor(() => expect(checkForUpdate).toHaveBeenCalled());
});

it("A-17, A-4: the app still offers it when the sync's state can't be read", async () => {
	globalThis.expectedConsole.push(/database is gone|The above error occurred/);
	sync = null;
	await showStatistics();
});
