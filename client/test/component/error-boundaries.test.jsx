// A failed live read or any other render error shows a message with Try again, in its own part of the app only (A-4;
// #214; ADR 0034, section 5). The boundary of the route pages: routing.test.jsx.
import { db } from "@/data/db.ts";
import { setMode } from "@/data/meta.ts";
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

	it("A-4: #214: going to another page closes a broken menu", async () => {
		await openBroken();
		await userEvent.click(screen.getByRole("link", { name: /Statistics/ }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(screen.queryByRole("heading", { name: "Something went wrong" })).toBeNull();
	});
});

describe("The app shell's error boundaries", () => {
	const header = {
		isBroken: () => screen.findByText("The navigation failed to load."),
		retry: () => userEvent.click(button(screen.getByRole("banner"), "Try again")),
		isBack: () => screen.findByRole("link", { name: /Statistics/ }),
	};
	const page = {
		isBroken: () => screen.findByRole("heading", { name: "Something went wrong" }),
		retry: () => userEvent.click(button(screen.getByRole("main"), "Try again")),
		isBack: () => screen.findByRole("heading", { name: "Protocols Page" }),
	};

	// Both read the mode (the page through the start guard), so one failure breaks both
	it.each([
		["header", "page", header, page],
		["page", "header", page, header],
	])(
		"A-4: #214: after a failed live read, the %s comes back with Try again while the %s is still broken",
		async (_first, _second, first, second) => {
			await renderShell("/protocols/private");
			await first.isBack();
			await second.isBack();
			const read = db.meta.get.bind(db.meta);
			const failing = vi
				.spyOn(db.meta, "get")
				.mockImplementation((key) => (key === "mode" ? Promise.reject(broken) : read(key)));
			await setMode("guest"); // a write makes the live reads run again
			expect(await first.isBroken()).toBeVisible();
			expect(await second.isBroken()).toBeVisible();

			failing.mockRestore();
			await first.retry();
			expect(await first.isBack()).toBeVisible();
			expect(await second.isBroken()).toBeVisible();
			await second.retry();
			expect(await second.isBack()).toBeVisible();
			expect(await first.isBack()).toBeVisible();
		}
	);
});
