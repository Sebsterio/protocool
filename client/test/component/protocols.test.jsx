// The Protocols page (routes "/protocols" -> redirect, "/protocols/private", "/protocols/public"; main container:
// containers/protocols).
import { setMeta } from "@/data/meta.ts";
import { deleteProtocol, getProtocol, listSavedProtocols } from "@/data/protocols.ts";
import { ACCOUNT_HEADER } from "@app/shared";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished } from "vitest";

import { flushIo } from "../unit/support/async.ts";

import { getPath, renderApp } from "./render.jsx";
import { startAccount, startGuest, target, user, withProtocol } from "./seed.js";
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
	targets: [target(ARMS_ID, "arms")],
});
/** What the list holds of it. */
const summaryOf = ({ id, name, author, publishedAt, targets }) => ({
	id,
	name,
	author,
	publishedAt,
	targets: targets.map(({ name: targetName, icon }) => ({ name: targetName, icon })),
});
const LIB_ID = "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4";
const ARMS_ID = "7d2e3f4a-5b6c-4d7e-8f80-91a2b3c4d5e6";
const BACK_ID = "8e3f4a5b-6c7d-4e8f-9a91-a2b3c4d5e6f7";

describe("Protocols page, private list", () => {
	it("P-1, P-3, P-7: lists the saved protocols with their actions; the only (standard) protocol can't be deleted", async () => {
		await startGuest();
		await renderApp("/protocols/private");

		expect(await screen.findByRole("heading", { name: "Protocols" })).toBeVisible();
		expect(screen.getByRole("button", { name: "Private", pressed: true })).toBeVisible();
		expect(screen.getByRole("button", { name: "Public", pressed: false })).toBeVisible();
		expect(await screen.findByText("Standard protocol")).toBeVisible();
		expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
		expect(screen.getByRole("button", { name: "Reset" })).toBeEnabled();
		expect(screen.getByRole("button", { name: "Duplicate" })).toBeEnabled();
		expect(screen.getByRole("button", { name: "Edit" })).toBeEnabled();
		await waitFor(() => expect(screen.getByRole("button", { name: "Active" })).toBeDisabled());
		const card = within(screen.getByRole("group", { name: "Standard protocol" }));
		expect(card.getByRole("button", { name: "Edit" })).toBeVisible();
		expect(
			screen.getByRole("img", {
				name: "Targets: Walking, Mobility, Balance, Cardio, Chest, Back, Shoulders, Biceps, Triceps, Core, Glutes, Quads, Hamstrings, Calves, Stretching",
			})
		).toBeVisible();
	});

	it("P-1: redirects /protocols to the private list", async () => {
		await startGuest();
		await renderApp("/protocols");
		expect(screen.getByRole("button", { name: "Private", pressed: true })).toBeVisible();
		expect(getPath()).toBe("/protocols/private");
	});

	it("A-3: opens the protocol's editor at /protocols/<id>/edit when Edit is clicked", async () => {
		await startGuest();
		await renderApp("/protocols/private");
		await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
		expect(getPath()).toBe("/protocols/standard/edit");
		expect(await screen.findByRole("heading", { name: "Edit protocol" })).toBeVisible();
	});

	it("A-2: shows the not-found view for a list that doesn't exist", async () => {
		await startGuest();
		await renderApp("/protocols/shared");
		expect(screen.getByRole("heading", { name: "Page not found" })).toBeVisible();
		expect(screen.queryByRole("heading", { name: "Protocols" })).toBeNull();
	});

	it("P-2, P-4, P-5: duplicates a protocol (new id, ' (copy)' name) and activates another", async () => {
		await startGuest();
		await renderApp("/protocols/private");
		await userEvent.click(await screen.findByRole("button", { name: "Duplicate" }));

		const copy = await screen.findByText("Standard protocol (copy)");
		await userEvent.click(within(copy.closest(".card")).getByRole("button", { name: "Activate" }));
		await waitFor(async () =>
			expect((await listSavedProtocols())[0].name).toBe("Standard protocol (copy)")
		);
		expect((await listSavedProtocols()).map((p) => p.name)).toEqual([
			"Standard protocol (copy)",
			"Standard protocol",
		]);
	});

	it("P-37: a card shows the protocol's targets, without the hidden ones", async () => {
		await startGuest();
		const targets = [target(ARMS_ID, "arms"), { ...target(BACK_ID, "back"), hidden: true }];
		await withProtocol("p1", { name: "Mine", targets });
		await renderApp("/protocols/private");
		const card = (await screen.findByText("Mine")).closest(".card");
		expect(within(card).getByRole("img", { name: "Targets: arms" })).toBeVisible();
	});

	it("P-6: deletes a protocol that isn't the last one", async () => {
		await startGuest();
		await withProtocol("p1", { name: "Mine", targets: [] });
		await renderApp("/protocols/private");
		const row = (await screen.findByText("Mine")).closest(".card");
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

		const row = (await screen.findByText("Mine")).closest(".card");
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
			http.get("*/api/library/summaries", () => {
				requests++;
				return HttpResponse.json([summaryOf(libraryProtocol(LIB_ID, "Strength 5x5", "Bob"))]);
			})
		);
		await startGuest();
		await renderApp("/protocols/public");

		expect(await screen.findByText("Strength 5x5")).toBeVisible();
		expect(screen.getByText("Bob")).toBeVisible();
		expect(screen.getByRole("button", { name: "View" })).toBeEnabled();
		expect(screen.queryByRole("button", { name: "More" })).toBeNull();
		expect(requests).toBe(1);
	});

	// Protocol 0 is the newest; the ids go the other way than the dates
	const many = (count) =>
		Array.from({ length: count }, (_, i) => ({
			...libraryProtocol(`5b0c1d2e-3f4a-4b5c-8d6e-${String(i).padStart(12, "0")}`, `P${i}`, "Bob"),
			publishedAt: new Date(Date.UTC(2024, 4, 1) - i * 1000).toISOString(),
		}));
	const serveLibrary = (all) => {
		const queries = [];
		server.use(
			http.get("*/api/library/summaries", ({ request }) => {
				const query = Object.fromEntries(new URL(request.url).searchParams);
				queries.push(query);
				const start = all.findIndex(({ id }) => id === query.beforeId) + 1;
				return HttpResponse.json(all.slice(start, start + Number(query.limit)).map(summaryOf));
			})
		);
		return queries;
	};
	const names = () => screen.getAllByText(/^P\d+$/).map((name) => name.textContent);
	const more = () => screen.findByRole("button", { name: "More" });

	it("P-9: More loads the next 20 below the first, and hides when none are left", async () => {
		const all = many(40);
		const queries = serveLibrary(all);
		await startGuest();
		await renderApp("/protocols/public");
		await userEvent.click(await more());
		await screen.findByText("P39");
		expect(names()).toEqual(all.map(({ name }) => name));
		expect(screen.queryByRole("button", { name: "More" })).toBeNull();
		expect(queries).toEqual([
			{ limit: "21" },
			{ limit: "21", before: all[19].publishedAt, beforeId: all[19].id },
		]);
	});

	it("P-9, P-11: when the next page can't be loaded, the list stays, and More tries again", async () => {
		serveLibrary(many(21));
		await startGuest();
		await renderApp("/protocols/public");
		await more();
		server.use(http.get("*/api/library/summaries", () => HttpResponse.error(), { once: true }));
		await userEvent.click(await more());
		await waitFor(() => expect(globalThis.document.querySelector(".alert")).not.toBeNull());
		expect(names()).toHaveLength(20);
		await userEvent.click(await more());
		expect(await screen.findByText("P20")).toBeVisible();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("P-9: More hands the focus to the first new row, unless the user has moved on", async () => {
		serveLibrary(many(45));
		await startGuest();
		await renderApp("/protocols/public");
		await userEvent.click(await more());
		await screen.findByText("P39");
		const views = () => screen.getAllByRole("button", { name: "View" });
		expect(views()[20]).toHaveFocus();

		await userEvent.click(await more());
		views()[0].focus();
		await screen.findByText("P44");
		expect(views()[0]).toHaveFocus();
	});

	it("P-9: the focus goes to the first new row after the last page too, when More is gone", async () => {
		serveLibrary(many(21));
		await startGuest();
		await renderApp("/protocols/public");
		await userEvent.click(await more());
		await screen.findByText("P20");
		expect(screen.queryByRole("button", { name: "More" })).toBeNull();
		expect(screen.getAllByRole("button", { name: "View" })[20]).toHaveFocus();
	});

	// Before M4 step 7 an empty library answered 404 "No protocols found" and the page showed it as an error.
	it("P-11: shows an empty list without an error when there are no public protocols", async () => {
		let requests = 0;
		server.use(
			http.get("*/api/library/summaries", () => {
				requests++;
				return HttpResponse.json([]);
			})
		);
		await startGuest();
		await renderApp("/protocols/public");

		await waitFor(() => expect(requests).toBe(1));
		await act(() => flushIo()); // event-loop turns, not time: a refetch would have been requested by now
		expect(globalThis.document.querySelector(".alert")).toBeNull();
		expect(screen.queryByRole("button", { name: /More|Try again/ })).toBeNull();
		// One fetch per mount: an empty answer used to refetch in a loop.
		expect(requests).toBe(1);
	});

	it("P-11: shows the server's error as an alert when the library can't be loaded", async () => {
		server.use(
			http.get("*/api/library/summaries", () =>
				HttpResponse.json(
					{ error: { code: "internal", message: "Library is down" } },
					{ status: 500 }
				)
			)
		);
		await startGuest();
		await renderApp("/protocols/public");
		expect(await screen.findByText("Library is down")).toBeVisible();
		expect(screen.queryByRole("button", { name: "More" })).toBeNull();

		server.use(
			http.get("*/api/library/summaries", () =>
				HttpResponse.json([summaryOf(libraryProtocol(LIB_ID, "Strength 5x5", "Bob"))])
			)
		);
		await userEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("Strength 5x5")).toBeVisible();
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
	});

	it("P-11: offline, the first load and More fail at once, with an alert and a button to try again", async () => {
		const online = () => onlineManager.setOnline(true);
		onTestFinished(online);
		const serveNothing = () =>
			server.use(http.get("*/api/library/summaries", () => HttpResponse.error(), { once: true }));
		serveLibrary(many(21));
		serveNothing();
		onlineManager.setOnline(false);
		await startGuest();
		await renderApp("/protocols/public");
		expect(await screen.findByRole("alert")).toBeVisible();

		await userEvent.click(screen.getByRole("button", { name: "Dismiss message" }));
		serveNothing();
		await userEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByRole("alert")).toBeVisible(); // a second failure is said again
		expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
		await userEvent.click(screen.getByRole("button", { name: "Try again" }));
		await more();
		expect(screen.queryByRole("alert")).toBeNull();

		serveNothing();
		await userEvent.click(await more());
		expect(await screen.findByRole("alert")).toBeVisible();
		await userEvent.click(screen.getByRole("button", { name: "Dismiss message" }));

		// Opening the list again doesn't bring the old error back
		await userEvent.click(screen.getByRole("button", { name: "Private" }));
		await userEvent.click(screen.getByRole("button", { name: "Public" }));
		await more();
		await act(() => flushIo());
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("P-10, P-12, P-13: opens the protocol preview in the modal when View is clicked, and Save keeps the protocol under its library id", async () => {
		server.use(
			http.get("*/api/library/summaries", () =>
				HttpResponse.json([summaryOf(libraryProtocol(LIB_ID, "Strength 5x5", "Bob"))])
			)
		);
		const release = Promise.withResolvers();
		server.use(
			http.get(`*/api/library/${LIB_ID}`, async () => {
				await release.promise;
				return HttpResponse.json(libraryProtocol(LIB_ID, "Strength 5x5", "Bob"));
			})
		);
		await startGuest();
		await renderApp("/protocols/public");

		await userEvent.click(await screen.findByRole("button", { name: "View" }));
		const modal = globalThis.document.querySelector(".modal");
		expect(within(modal).getByRole("heading", { name: "Strength 5x5" })).toBeVisible();

		// The rest is still loading
		expect(within(modal).getByRole("status")).toHaveTextContent("Loading");
		expect(within(modal).getByRole("button", { name: "Save" })).toBeDisabled();
		expect(within(modal).getByRole("button", { name: "Activate" })).toBeDisabled();
		release.resolve();
		expect(await within(modal).findByText("Strength 5x5 description")).toBeVisible();

		await userEvent.click(within(modal).getByRole("button", { name: "Save" }));
		await waitFor(() => expect(globalThis.document.querySelector(".modal")).toBeNull());
		expect((await getProtocol(LIB_ID))?.name).toBe("Strength 5x5");
		// The list marks it as saved (greyed out)
		await waitFor(() =>
			expect(screen.getByText("Strength 5x5").closest(".card")).toHaveClass("card--greyedOut")
		);
	});

	it("P-11, P-12: when the rest of a protocol can't be loaded, the preview says why and tries again", async () => {
		const protocol = libraryProtocol("5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c5", "Gone", "Bob");
		server.use(
			http.get("*/api/library/summaries", () => HttpResponse.json([summaryOf(protocol)])),
			http.get(
				`*/api/library/${protocol.id}`,
				() =>
					HttpResponse.json(
						{ error: { code: "not_found", message: "It is no longer in the library." } },
						{ status: 404 }
					),
				{ once: true }
			),
			http.get(`*/api/library/${protocol.id}`, () => HttpResponse.json(protocol))
		);
		await startGuest();
		await renderApp("/protocols/public");
		await userEvent.click(await screen.findByRole("button", { name: "View" }));
		expect(await screen.findByText("It is no longer in the library.")).toBeVisible();
		expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

		await userEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("Gone description")).toBeVisible();
		expect(screen.getByRole("region", { name: "Protocol details" })).toHaveFocus();
		expect(screen.queryByText("It is no longer in the library.")).toBeNull();
		expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
	});

	it("P-11, P-12: offline, the preview fails at once, and a protocol that is saved already can still be activated", async () => {
		onTestFinished(() => onlineManager.setOnline(true));
		const [saved, other] = ["6", "7"].map((end) =>
			libraryProtocol(`5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c${end}`, `Protocol ${end}`, "Bob")
		);
		server.use(
			http.get("*/api/library/summaries", () => HttpResponse.json([saved, other].map(summaryOf))),
			http.get("*/api/library/:id", () => HttpResponse.error())
		);
		await startGuest();
		await withProtocol(saved.id, { name: saved.name, targets: saved.targets });
		await renderApp("/protocols/public");
		const [viewSaved, viewOther] = await screen.findAllByRole("button", { name: "View" });
		onlineManager.setOnline(false);
		await userEvent.click(viewOther);
		expect(await screen.findByRole("button", { name: "Try again" })).toBeVisible();
		expect(screen.getByRole("button", { name: "Activate" })).toBeDisabled();
		await userEvent.click(screen.getByRole("button", { name: "Back" }));

		await userEvent.click(viewSaved);
		await screen.findByRole("button", { name: "Try again" });
		await userEvent.click(screen.getByRole("button", { name: "Activate" }));
		await waitFor(async () => expect((await listSavedProtocols())[0].id).toBe(saved.id));
	});
});

describe("Protocols page, the user's own published protocols (P-36)", () => {
	const own = (id, name) => ({
		...summaryOf(libraryProtocol(id, name, "Ann")),
		allowRepublish: true,
	});
	const OTHER_ID = "6c1d2e3f-4a5b-4c6d-9e7f-8091a2b3c4d5";
	const useLibrary = (max = 5) => {
		const library = { published: [own(LIB_ID, "Strength"), own(OTHER_ID, "Running")] };
		server.use(
			http.get("*/api/library/summaries", () =>
				HttpResponse.json(library.published.map(({ allowRepublish: _, ...summary }) => summary))
			),
			http.get("*/api/library/mine", () =>
				HttpResponse.json({ published: library.published, max })
			),
			http.delete("*/api/library/:id", ({ params }) => {
				library.published = library.published.filter(({ id }) => id !== params.id);
				return new HttpResponse(null, { status: 204 });
			})
		);
		return library;
	};

	it("P-11, P-36: Try again asks for them again too", async () => {
		await startAccount();
		useLibrary();
		server.use(
			http.get("*/api/library/summaries", () => HttpResponse.error(), { once: true }),
			http.get("*/api/library/mine", () => HttpResponse.error(), { once: true })
		);
		await renderApp("/protocols/public", { user });
		await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
		expect(await screen.findByRole("button", { name: "Published by you (2 of 5)" })).toBeVisible();
	});

	it("#222: when another account takes over the browser, nothing of the first one's shows", async () => {
		await startAccount();
		useLibrary();
		await renderApp("/protocols/public", { user });
		await screen.findByRole("button", { name: "Published by you (2 of 5)" });

		const asked = [];
		server.use(
			http.get("*/api/auth/get-session", () =>
				HttpResponse.json({ user: { ...user, id: "u2", name: "Bob" }, session: { id: "s2" } })
			),
			http.get("*/api/library/mine", ({ request }) => {
				asked.push(request.headers.get(ACCOUNT_HEADER));
				return new Promise(() => {}); // Bob's answer takes its time
			})
		);
		await act(() => setMeta("accountId", "u2"));
		await waitFor(() => expect(asked).toEqual(["u2"]));
		expect(screen.queryByRole("button", { name: /Published by you/ })).toBeNull();
	});

	it("P-36: the preview says when a protocol was updated", async () => {
		await startGuest();
		const library = useLibrary();
		library.published[0].updatedAt = "2024-06-02T12:00:00.000Z";
		server.use(
			http.get(`*/api/library/${LIB_ID}`, () =>
				HttpResponse.json(libraryProtocol(LIB_ID, "Strength", "Ann"))
			)
		);
		await renderApp("/protocols/public");
		const card = within(await screen.findByRole("group", { name: "Strength" }));
		await userEvent.click(card.getByRole("button", { name: "View" }));
		expect(
			await screen.findByText(/^By Ann, published .* 2024, updated Sun Jun 02 2024$/)
		).toBeVisible();
	});

	it("P-36: lists them on request, and Unpublish takes one out of both lists", async () => {
		await startAccount();
		useLibrary();
		await renderApp("/protocols/public", { user });
		await screen.findByRole("group", { name: "Strength" });
		const toggle = await screen.findByRole("button", { name: "Published by you (2 of 5)" });
		expect(screen.queryByRole("button", { name: "Unpublish" })).toBeNull();
		await userEvent.click(toggle);
		const card = within(screen.getByRole("group", { name: "Strength, published by you" }));
		await userEvent.click(card.getByRole("button", { name: "Unpublish" }));
		const ask = within(await screen.findByRole("alertdialog", { name: "Unpublish Strength?" }));
		await userEvent.click(ask.getByRole("button", { name: "Unpublish" }));

		await screen.findByRole("button", { name: "Published by you (1 of 5)" });
		expect(screen.queryByRole("alertdialog")).toBeNull();
		await waitFor(() => expect(screen.queryByRole("group", { name: "Strength" })).toBeNull());
		expect(screen.getByRole("group", { name: "Running" })).toBeVisible();
	});

	it("P-36: shows no number to reach for an account without a limit, and nothing to a guest", async () => {
		await startAccount();
		useLibrary(null);
		const { unmount } = await renderApp("/protocols/public", { user });
		expect(await screen.findByRole("button", { name: "Published by you (2)" })).toBeVisible();
		unmount();
		await startGuest();
		await renderApp("/protocols/public");
		await screen.findByRole("group", { name: "Strength" });
		expect(screen.queryByRole("button", { name: /Published by you/ })).toBeNull();
	});
});
