// The Protocols page (routes "/protocols" -> redirect, "/protocols/private", "/protocols/public"; main container:
// containers/protocols).
import { deleteProtocol, getProtocol, listSavedProtocols } from "@/data/protocols.ts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";

import { flushIo } from "../unit/support/async.ts";

import { getPath, renderApp } from "./render.jsx";
import { startGuest, target, withProtocol } from "./seed.js";
import { server } from "./server.js";

// What the API returns for a library protocol
const libraryProtocol = (id, name, author) => ({
	id,
	name,
	author,
	description: `${name} description`,
	publishedAt: "2024-05-01T00:00:00.000Z",
	allowRepublish: true,
	sources: [],
	targets: [target("7d2e3f4a-5b6c-4d7e-8f80-91a2b3c4d5e6", "arms")],
});
const LIB_ID = "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4";

describe("Protocols page, private list", () => {
	it("P-1, P-3, P-7: lists the saved protocols with their actions; the only (standard) protocol can't be deleted", async () => {
		await startGuest();
		await renderApp("/protocols/private");

		expect(await screen.findByRole("heading", { name: "Protocols Page" })).toBeVisible();
		expect(screen.getByRole("button", { name: "Private" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Public" })).toBeEnabled();
		expect(await screen.findByText("Standard protocol")).toBeVisible();
		expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Duplicate" })).toBeEnabled();
		expect(screen.getByRole("button", { name: "Edit" })).toBeEnabled();
		await waitFor(() => expect(screen.getByRole("button", { name: "Activate" })).toBeDisabled());
	});

	it("P-1: redirects /protocols to the private list", async () => {
		await startGuest();
		await renderApp("/protocols");
		expect(screen.getByRole("button", { name: "Private" })).toBeDisabled();
		expect(getPath()).toBe("/protocols/private");
	});

	it("A-3: opens the protocol's editor at /protocols/<id>/edit when Edit is clicked", async () => {
		await startGuest();
		await renderApp("/protocols/private");
		await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
		expect(getPath()).toBe("/protocols/standard/edit");
		expect(await screen.findByRole("heading", { name: "Edit Protocol" })).toBeVisible();
	});

	it("A-2: shows the not-found view for a list that doesn't exist", async () => {
		await startGuest();
		await renderApp("/protocols/shared");
		expect(screen.getByRole("heading", { name: "Page not found" })).toBeVisible();
		expect(screen.queryByRole("heading", { name: "Protocols Page" })).toBeNull();
	});

	it("P-2, P-4, P-5: duplicates a protocol (new id, ' (copy)' name) and activates another", async () => {
		await startGuest();
		await renderApp("/protocols/private");
		await userEvent.click(await screen.findByRole("button", { name: "Duplicate" }));

		const copy = await screen.findByText("Standard protocol (copy)");
		await userEvent.click(
			within(copy.closest(".snippet")).getByRole("button", { name: "Activate" })
		);
		await waitFor(async () =>
			expect((await listSavedProtocols())[0].name).toBe("Standard protocol (copy)")
		);
		expect((await listSavedProtocols()).map((p) => p.name)).toEqual([
			"Standard protocol (copy)",
			"Standard protocol",
		]);
	});

	it("P-6: deletes a protocol that isn't the last one", async () => {
		await startGuest();
		await withProtocol("p1", { name: "Mine", targets: [] });
		await renderApp("/protocols/private");
		const row = (await screen.findByText("Mine")).closest(".snippet");
		await userEvent.click(within(row).getByRole("button", { name: "Delete" }));
		// Delete asks first (P-6)
		const ask = await screen.findByRole("alertdialog");
		await userEvent.click(within(ask).getByRole("button", { name: "Delete protocol, keep data" }));
		await waitFor(() => expect(screen.queryByText("Mine")).toBeNull());
		expect(await getProtocol("p1")).toBeUndefined();
	});

	it("P-6, P-7: the only saved protocol reads Reset, asks under its own title with P-6's choices, and the starter comes back", async () => {
		await startGuest();
		const mine = "00000000-0000-4000-8000-0000000000c1";
		await withProtocol(
			mine,
			{ name: "Mine", sources: [], targets: [target("standard-x", "x")] },
			{
				current: true,
			}
		);
		await deleteProtocol("standard");
		await renderApp("/protocols/private");

		const row = (await screen.findByText("Mine")).closest(".snippet");
		const reset = within(row).getByRole("button", { name: "Reset" });
		await userEvent.click(reset);
		let ask = await screen.findByRole("alertdialog");
		expect(within(ask).getByRole("heading", { name: "Reset Mine?" })).toBeVisible();
		expect(within(ask).getByText("The starter protocol replaces it.")).toBeVisible();
		await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(reset).toHaveFocus(); // focus returns to the button that opened the dialog
		expect(await getProtocol(mine)).toBeTruthy();

		await userEvent.click(reset);
		ask = await screen.findByRole("alertdialog");
		await userEvent.click(within(ask).getByRole("button", { name: "Delete protocol, keep data" }));
		expect(await screen.findByText("Standard protocol")).toBeVisible();
		await waitFor(() => expect(screen.queryByText("Mine")).toBeNull());
	});
});

describe("Protocols page, public list", () => {
	it("P-9: downloads the public protocols and lists them with their authors", async () => {
		let requests = 0;
		server.use(
			http.get("*/api/library", () => {
				requests++;
				return HttpResponse.json([libraryProtocol(LIB_ID, "Strength 5x5", "Bob")]);
			})
		);
		await startGuest();
		await renderApp("/protocols/public");

		expect(await screen.findByText("Strength 5x5")).toBeVisible();
		expect(screen.getByText("Bob")).toBeVisible();
		expect(screen.getByRole("button", { name: "View" })).toBeEnabled();
		expect(await screen.findByRole("button", { name: "More" })).toBeVisible();
		expect(requests).toBe(1);
	});

	// Before M4 step 7 an empty library answered 404 "No protocols found" and the page showed it as an error.
	it("P-11: shows an empty list without an error when there are no public protocols", async () => {
		let requests = 0;
		server.use(
			http.get("*/api/library", () => {
				requests++;
				return HttpResponse.json([]);
			})
		);
		await startGuest();
		await renderApp("/protocols/public");

		await waitFor(() => expect(requests).toBe(1));
		expect(await screen.findByRole("button", { name: "More" })).toBeVisible();
		await act(() => flushIo()); // event-loop turns, not time: a refetch would have been requested by now
		expect(globalThis.document.querySelector(".alert")).toBeNull();
		// One fetch per mount: an empty answer used to refetch in a loop.
		expect(requests).toBe(1);
	});

	it("P-11: shows the server's error as an alert when the library can't be loaded", async () => {
		server.use(
			http.get("*/api/library", () =>
				HttpResponse.json(
					{ error: { code: "internal", message: "Library is down" } },
					{ status: 500 }
				)
			)
		);
		await startGuest();
		await renderApp("/protocols/public");
		expect(await screen.findByText("Library is down")).toBeVisible();
	});

	it("P-10, P-12, P-13: opens the protocol preview in the modal when View is clicked, and Save keeps the protocol under its library id", async () => {
		server.use(
			http.get("*/api/library", () =>
				HttpResponse.json([libraryProtocol(LIB_ID, "Strength 5x5", "Bob")])
			)
		);
		await startGuest();
		await renderApp("/protocols/public");

		await userEvent.click(await screen.findByRole("button", { name: "View" }));
		const modal = globalThis.document.querySelector(".modal");
		expect(within(modal).getByRole("heading", { name: "Strength 5x5" })).toBeVisible();

		await userEvent.click(within(modal).getByRole("button", { name: "Save" }));
		await waitFor(() => expect(globalThis.document.querySelector(".modal")).toBeNull());
		expect((await getProtocol(LIB_ID))?.name).toBe("Strength 5x5");
		// The list marks it as saved (greyed out)
		await waitFor(() =>
			expect(screen.getByText("Strength 5x5").closest(".snippet")).toHaveClass("snippet--greyedOut")
		);
	});
});
