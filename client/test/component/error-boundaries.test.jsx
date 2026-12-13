// A failed live read or any other render error shows a message with Try again, in its own part of the app only (A-4;
// #214; ADR 0034, section 5). The boundary of the route pages: routing.test.jsx.
import { db } from "@/data/db.ts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderShell } from "./render.jsx";
import { startGuest, target, withProtocol } from "./seed.js";

const P = "00000000-0000-4000-8000-0000000000c1";
const ARMS = target("00000000-0000-4000-8000-0000000000c2", "arms");

beforeEach(async () => {
	globalThis.expectedConsole.push(/database is gone|The above error occurred/);
	await startGuest();
	await withProtocol(P, { name: "Mine", targets: [ARMS] });
});
afterEach(() => vi.restoreAllMocks());

const button = (scope, name) => within(scope).getByRole("button", { name });
const broken = new Error("The database is gone");
const pageHeading = () => screen.findByRole("heading", { name: "Protocols Page" });

// The reads of the mode, in the order the app asks: the header's, then the start guard's
const failModeRead = (nth) => {
	const read = db.meta.get.bind(db.meta);
	let count = 0;
	vi.spyOn(db.meta, "get").mockImplementation((key) =>
		key === "mode" && ++count === nth ? Promise.reject(broken) : read(key)
	);
};

describe("The modal's error boundary", () => {
	const openBroken = async () => {
		await renderShell(`/protocols/${P}/edit`);
		await userEvent.type(await screen.findByLabelText("Protocol Name:"), " draft");
		vi.spyOn(db.protocols, "get").mockRejectedValueOnce(broken);
		await userEvent.click(button(screen.getByText("arms").closest(".snippet"), "Edit"));
		const dialog = screen.getByRole("dialog", { name: "Target" });
		await within(dialog).findByRole("heading", { name: "Something went wrong" });
		return dialog;
	};
	const pageIsIntact = () =>
		expect(screen.getByLabelText("Protocol Name:")).toHaveValue("Mine draft");

	it("A-4: #214: a menu whose live read fails says so, and Try again loads it; the page stays", async () => {
		const dialog = await openBroken();
		pageIsIntact();
		await userEvent.click(button(dialog, "Try again"));
		expect(await within(dialog).findByLabelText("name")).toHaveValue("arms");
		pageIsIntact();
	});

	it("A-4: #214: a broken menu can be closed without losing the page, and the next one opens", async () => {
		await userEvent.click(button(await openBroken(), "Close"));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		pageIsIntact();

		await userEvent.click(button(screen.getByText("arms").closest(".snippet"), "Edit"));
		expect(await within(screen.getByRole("dialog")).findByLabelText("name")).toHaveValue("arms");
	});
});

describe("The app shell's error boundaries", () => {
	it("A-4: #214: the header's failed live read shows Try again in its place; the page stays", async () => {
		failModeRead(1);
		await renderShell("/protocols/private");
		const header = await screen.findByRole("banner");
		expect(within(header).getByText("The navigation failed to load.")).toBeVisible();
		expect(await pageHeading()).toBeVisible();

		await userEvent.click(button(header, "Try again"));
		expect(await screen.findByRole("link", { name: /Statistics/ })).toBeVisible();
		expect(await pageHeading()).toBeVisible();
	});

	it("A-4: #214: the start guard's failed live read shows Try again; the header stays", async () => {
		failModeRead(2);
		await renderShell("/protocols/private");
		expect(await screen.findByRole("heading", { name: "Something went wrong" })).toBeVisible();
		expect(await screen.findByRole("link", { name: /Statistics/ })).toBeVisible();

		await userEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await pageHeading()).toBeVisible();
	});
});
