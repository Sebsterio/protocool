// The protocol editor (route "/protocols/:protocolId/edit", main container: containers/protocol-menu).
import { queryClient } from "@/api/query-client.ts";
import { setMeta } from "@/data/meta.ts";
import { hideTargetIn, showTargetIn, updateProtocol } from "@/data/protocol-edits.ts";
import { deleteProtocol, getProtocol } from "@/data/protocols.ts";
import { ACCOUNT_HEADER } from "@app/shared";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished } from "vitest";

import { flushIo } from "../unit/support/async.ts";

import { renderApp } from "./render.jsx";
import { startAccount, startGuest, target, user, withProtocol } from "./seed.js";
import { server } from "./server.js";
import { holdWrites } from "./writes.js";

const arms = target("standard-arms", "arms");
const back = target("standard-back", "back");
const protocol = { name: "My protocol", description: "Pull and push", targets: [arms, back] };

const renderEditor = async ({ signedIn = true } = {}) => {
	if (signedIn) await startAccount();
	else await startGuest();
	await withProtocol("p1", protocol);
	await renderApp("/protocols/p1/edit", { user: signedIn ? user : null });
	await screen.findByRole("heading", { name: "Edit protocol" });
};

describe("Protocol editor", () => {
	it("P-15, P-16: shows the protocol's name, description and targets", async () => {
		await renderEditor();
		expect(screen.getByLabelText("Name")).toHaveValue("My protocol");
		expect(screen.getByLabelText("Description")).toHaveValue("Pull and push");
		expect(screen.getByText("arms")).toBeVisible();
		expect(screen.getByText("back")).toBeVisible();
	});

	it("P-15: keeps Save and Cancel disabled until something is edited, and Cancel restores the values", async () => {
		await renderEditor();
		const save = screen.getByRole("button", { name: "Save" });
		const cancel = screen.getByRole("button", { name: "Cancel" });
		expect(save).toBeDisabled();
		expect(cancel).toBeDisabled();

		await userEvent.type(screen.getByLabelText("Name"), " v2");
		expect(save).toBeEnabled();

		await userEvent.click(cancel);
		expect(screen.getByLabelText("Name")).toHaveValue("My protocol");
		expect(save).toBeDisabled();
	});

	it("P-15: saves the edit in the local database (and nowhere else: the sync service sends it)", async () => {
		await renderEditor();
		await userEvent.type(screen.getByLabelText("Name"), " v2");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(async () => expect((await getProtocol("p1")).name).toBe("My protocol v2"));
		expect((await getProtocol("p1")).targets.map((f) => f.id)).toEqual([
			"standard-arms",
			"standard-back",
		]);
	});

	it("P-15: refuses an empty protocol name with an alert, saving nothing", async () => {
		await renderEditor();
		await userEvent.clear(screen.getByLabelText("Name"));
		await userEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(await screen.findByText(/protocol name must be 1 to 100 characters/)).toBeVisible();
		expect((await getProtocol("p1")).name).toBe("My protocol");
	});

	it("P-18, P-21: duplicates a target (a new target with its own id, before the original) and deletes one", async () => {
		await renderEditor();
		const arm = screen.getByText("arms").closest(".card");
		await userEvent.click(within(arm).getByRole("button", { name: "Duplicate" }));

		await waitFor(async () => expect((await getProtocol("p1")).targets).toHaveLength(3));
		const [copy, original] = (await getProtocol("p1")).targets;
		expect(copy.name).toBe("arms (copy)");
		expect(copy.id).not.toBe(original.id);
		expect(original.id).toBe("standard-arms");

		// Delete asks first (P-21)
		const row = (await screen.findByText("arms (copy)")).closest(".card");
		await userEvent.click(within(row).getByRole("button", { name: "Delete" }));
		const ask = await screen.findByRole("alertdialog");
		await userEvent.click(within(ask).getByRole("button", { name: "Delete" }));
		await waitFor(async () => expect((await getProtocol("p1")).targets).toHaveLength(2));
	});

	it("P-16: moves a target down", async () => {
		await renderEditor();
		const arm = screen.getByText("arms").closest(".card");
		await userEvent.click(within(arm).getByRole("button", { name: "Down" }));
		await waitFor(async () =>
			expect((await getProtocol("p1")).targets.map((f) => f.name)).toEqual(["back", "arms"])
		);
	});

	it("P-15: keeps unsaved input in the name field when a target is duplicated", async () => {
		await renderEditor();
		await userEvent.type(screen.getByLabelText("Name"), " draft");
		const arm = screen.getByText("arms").closest(".card");
		await userEvent.click(within(arm).getByRole("button", { name: "Duplicate" }));
		await screen.findByText("arms (copy)");
		expect(screen.getByLabelText("Name")).toHaveValue("My protocol draft");
	});

	it("P-15: keeps unsaved name and description input when a target's editor is opened and cancelled", async () => {
		await renderEditor();
		await userEvent.type(screen.getByLabelText("Name"), " draft");
		await userEvent.type(screen.getByLabelText("Description"), " draft");
		const arm = screen.getByText("arms").closest(".card");
		await userEvent.click(within(arm).getByRole("button", { name: "Edit" }));
		const menu = within(await screen.findByRole("dialog"));
		await userEvent.click(await menu.findByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

		expect(screen.getByLabelText("Name")).toHaveValue("My protocol draft");
		expect(screen.getByLabelText("Description")).toHaveValue("Pull and push draft");
	});
});

const COPY = {
	id: "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4",
	protocolId: "p1",
	name: "My protocol",
	author: "Ann",
	publishedAt: "2024-05-01T12:00:00.000Z",
	targets: [],
	allowRepublish: false,
};
/** A library that holds these copies of the user's. `fail` answers the changes instead. */
const useLibrary = (published = [COPY], max = 5) => {
	const library = { published, received: [], removed: [], fail: undefined };
	server.use(
		http.get("*/api/library/mine", () => HttpResponse.json({ published: library.published, max })),
		http.post("*/api/library", async ({ request }) => {
			const body = await request.json();
			library.received.push(body);
			if (library.fail) return library.fail();
			const old = library.published.find(({ protocolId }) => protocolId === body.protocolId);
			const copy = {
				...COPY,
				...old,
				id: crypto.randomUUID(),
				allowRepublish: body.allowRepublish,
			};
			if (old) copy.updatedAt = "2024-06-02T12:00:00.000Z";
			library.published = [copy, ...library.published.filter((other) => other !== old)];
			return HttpResponse.json({ id: copy.id }, { status: 201 });
		}),
		http.delete("*/api/library/:id", ({ params, request }) => {
			library.removed.push([params.id, request.headers.get(ACCOUNT_HEADER)]);
			if (library.fail) return library.fail();
			library.published = library.published.filter(({ id }) => id !== params.id);
			return new HttpResponse(null, { status: 204 });
		})
	);
	return library;
};

describe("Protocol editor, publishing (#121)", () => {
	const askToPublish = async () => {
		await userEvent.click(screen.getByRole("button", { name: "Publish" }));
		return within(await screen.findByRole("alertdialog"));
	};
	const publish = async () =>
		userEvent.click((await askToPublish()).getByRole("button", { name: "Publish" }));

	const source = (name, author, allowRepublish = true) => ({
		id: crypto.randomUUID(),
		name,
		author,
		allowRepublish,
	});
	const renderWith = async (changes) => {
		await startAccount();
		await withProtocol("p1", { ...protocol, ...changes });
		await renderApp("/protocols/p1/edit", { user });
		return screen.findByRole("button", { name: "Publish" });
	};

	it("P-32: asks whether others may republish the copy, ticked by default, and sends the choice", async () => {
		const library = useLibrary([]);
		await renderEditor();
		let ask = await askToPublish();
		const choice = () => ask.getByRole("checkbox", { name: "Allow others to republish" });
		expect(choice()).toBeChecked();
		await userEvent.click(choice());
		await userEvent.click(ask.getByRole("button", { name: "Cancel" }));
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(library.received).toEqual([]);

		ask = await askToPublish();
		expect(choice()).toBeChecked();
		await userEvent.click(choice());
		await userEvent.click(ask.getByRole("button", { name: "Publish" }));
		await screen.findByRole("button", { name: "Published" });
		expect(library.received.map(({ allowRepublish }) => allowRepublish)).toEqual([false]);
	});

	it("P-32: the question's own text names the choice, and a publish that failed is asked again as it was", async () => {
		server.use(http.post("*/api/library", () => HttpResponse.error()));
		await renderEditor();
		let ask = await askToPublish();
		expect(screen.getByRole("alertdialog")).toHaveAccessibleDescription(
			/unless you untick the box/
		);
		await userEvent.click(ask.getByRole("checkbox"));
		await userEvent.click(ask.getByRole("button", { name: "Publish" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("may or may not be published");
		expect(screen.getByRole("button", { name: "Publish" })).toHaveFocus();
		ask = await askToPublish();
		expect(ask.getByRole("checkbox")).not.toBeChecked();
		expect(screen.queryByRole("alert")).toBeNull(); // it would cover the question, and stay after a success
	});

	it("P-31: the question goes when the protocol is deleted elsewhere, and an unsaved draft stays", async () => {
		await renderEditor();
		await userEvent.type(screen.getByLabelText("Description"), " draft");
		await askToPublish();
		await act(() => deleteProtocol("p1", undefined, { deleteData: true }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(screen.getByLabelText("Description")).toHaveValue("Pull and push draft");
	});

	it("#30: says before publishing that unsaved changes aren't in it", async () => {
		await renderEditor();
		let ask = await askToPublish();
		expect(ask.queryByText(/unsaved changes/)).toBeNull();
		await userEvent.click(ask.getByRole("button", { name: "Cancel" }));
		await userEvent.type(screen.getByLabelText("Description"), " draft");
		ask = await askToPublish();
		expect(ask.getByText(/unsaved changes/)).toBeVisible();
	});

	it("P-14, P-32: shows the sources in order, and why Publish is disabled when one doesn't allow it", async () => {
		const button = await renderWith({
			sources: [source("Strength", "Bob"), source("Strength 2", "Cleo", false)],
			targets: [{ ...arms, hidden: true }], // the source is what the user can't change, so it comes first
		});
		const list = screen.getByRole("list", { name: "Imported from" });
		expect(within(list).getAllByRole("listitem")).toHaveLength(2);
		expect(list).toHaveTextContent("Strength, by BobStrength 2, by Cleo");
		expect(button).toBeDisabled();
		expect(screen.getByText(/Cleo doesn't allow others to republish "Strength 2"/)).toBeVisible();
	});

	it("P-31: says why Publish is disabled when no target is visible, also when that happens while it asks", async () => {
		await renderEditor();
		expect(screen.queryByText(/You can't publish/)).toBeNull();
		let ask = await askToPublish();
		await userEvent.click(ask.getByRole("checkbox"));
		await act(async () => {
			await hideTargetIn("p1", arms.id);
			await hideTargetIn("p1", back.id);
		});
		expect(await screen.findByText(/it has no visible target/)).toBeVisible();
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();

		// A new question, so its box is ticked (P-32)
		await act(() => showTargetIn("p1", arms.id));
		await waitFor(() => expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled());
		ask = await askToPublish();
		expect(ask.getByRole("checkbox")).toBeChecked();
	});

	it("P-31: says why Publish is disabled when the protocol is too large", async () => {
		const targets = Array.from({ length: 30 }, (_, i) => ({
			...arms,
			id: crypto.randomUUID(),
			name: `t${i}`,
			description: "x".repeat(1000),
		}));
		const button = await renderWith({ targets });
		expect(button).toBeDisabled();
		expect(screen.getByText(/it is too large/)).toBeVisible();
	});

	it("P-14: shows no sources for a protocol of the user's own", async () => {
		await renderEditor();
		expect(screen.queryByText("Imported from")).toBeNull();
	});
	it("P-31: hides Publish when nobody is signed in", async () => {
		await renderEditor({ signedIn: false });
		expect(screen.queryByRole("button", { name: /^Publish/ })).toBeNull();
	});

	it("P-31: publishes the protocol's data to the library when signed in, and shows it as published", async () => {
		const library = useLibrary([]);
		await renderEditor();
		await publish();

		const published = await screen.findByRole("button", { name: "Published" });
		// Not `disabled`, which would drop the focus that the question gave back
		expect(published).toHaveAttribute("aria-disabled", "true");
		expect(published).toHaveFocus();
		await userEvent.click(published);
		expect(screen.queryByRole("alertdialog")).toBeNull();
		const [received] = library.received;
		expect(received.protocol).toMatchObject({ name: "My protocol", description: "Pull and push" });
		expect(received.allowRepublish).toBe(true);
		expect(received.id).toBeUndefined();
		expect(received.protocolId).toBe("p1");
		expect(received.protocol.targets.map((f) => f.id)).toEqual(["standard-arms", "standard-back"]);
	});

	it("P-31: publishes the protocol as it is when Publish is pressed, not as the page last showed it", async () => {
		const library = useLibrary([]);
		await renderEditor();
		const release = await holdWrites(() =>
			updateProtocol("p1", { description: "Changed elsewhere" })
		);
		await publish();
		await release();

		expect(await screen.findByRole("button", { name: "Published" })).toBeVisible();
		const [received] = library.received;
		expect(received.protocol.description).toBe("Changed elsewhere");
	});

	it("P-31: shows an alert and sends nothing when the protocol is gone by the time Publish is pressed", async () => {
		let sent = false;
		server.use(
			http.post("*/api/library", () => {
				sent = true;
				return HttpResponse.json({ id: "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4" }, { status: 201 });
			})
		);
		await renderEditor();
		// With its data: "p1" isn't an id that archived targets could name
		const release = await holdWrites(() => deleteProtocol("p1", undefined, { deleteData: true }));
		await publish();
		await release();

		expect(await screen.findByText(/no longer exists/)).toBeVisible();
		expect(sent).toBe(false);
	});

	it("P-31: offline, Publish fails at once and sends nothing later", async () => {
		let requests = 0;
		server.use(
			http.post("*/api/library", () => {
				requests++;
				return HttpResponse.error();
			})
		);
		await renderEditor();
		onlineManager.setOnline(false);
		onTestFinished(() => onlineManager.setOnline(true));
		await publish();

		expect(await screen.findByRole("alert")).toBeVisible();
		expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
		expect(requests).toBe(1);
		onlineManager.setOnline(true);
		await flushIo();
		expect(requests).toBe(1);
	});

	it("P-31: shows the server's message as an alert when publishing fails, and offers Publish again", async () => {
		server.use(
			http.post("*/api/library", () =>
				HttpResponse.json(
					{ error: { code: "bad_request", message: "Too many protocols" } },
					{ status: 400 }
				)
			)
		);
		await renderEditor();
		await publish();
		expect(await screen.findByText("Too many protocols")).toBeVisible();
		expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
	});

	const CHANGED = "Nothing was done: the account in this browser changed in another tab.";

	it("#222: names the signed-in account; when the session is another one's by now, says so and offers no more Publish", async () => {
		let account;
		server.use(
			http.post("*/api/library", ({ request }) => {
				account = request.headers.get(ACCOUNT_HEADER);
				return HttpResponse.json(
					{ error: { code: "conflict", message: "Another account" } },
					{ status: 409 }
				);
			})
		);
		await renderEditor();
		server.use(
			http.get("*/api/auth/get-session", () =>
				HttpResponse.json({ user: { id: "u2", name: "Bob" }, session: { id: "s2" } })
			)
		);
		await publish();

		expect(await screen.findByText(CHANGED)).toBeVisible();
		expect(account).toBe("u1");
		expect(screen.queryByRole("button", { name: /^Publish/ })).toBeNull();
		expect(await getProtocol("p1")).toBeDefined();
	});

	it("#222: sends nothing when the device holds another account's data by now", async () => {
		let sent = false;
		server.use(
			http.post("*/api/library", () => {
				sent = true;
				return HttpResponse.json({ id: "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4" }, { status: 201 });
			})
		);
		await renderEditor();
		server.use(http.get("*/api/auth/get-session", () => HttpResponse.json(null)));
		// Another tab joins another account just before the click; this tab hasn't seen it
		const release = await holdWrites(() => setMeta("accountId", "u2"));
		await publish();
		await release();

		expect(await screen.findByText(CHANGED)).toBeVisible();
		expect(sent).toBe(false);
		// This tab has no user any more
		await waitFor(() => expect(screen.queryByRole("button", { name: /^Publish/ })).toBeNull());
	});
});

describe("Protocol editor, updating and unpublishing (P-36)", () => {
	const button = (name) => screen.findByRole("button", { name });
	const ask = async (name) => {
		await userEvent.click(await button(name));
		return within(await screen.findByRole("alertdialog"));
	};

	it("P-36: a published protocol offers Update, which starts with what the copy allows and sends the protocol's id", async () => {
		const library = useLibrary();
		await renderEditor();
		expect(await screen.findByText("In the library since Wed May 01 2024")).toBeVisible();
		const question = await ask("Update");
		expect(screen.getByRole("alertdialog")).toHaveAccessibleName(
			"Update My protocol in the library?"
		);
		expect(question.getByRole("checkbox")).not.toBeChecked();
		expect(screen.getByRole("alertdialog")).toHaveAccessibleDescription(/if you tick the box/);
		await userEvent.click(question.getByRole("button", { name: "Update" }));

		expect(await button("Published")).toHaveFocus();
		expect(
			await screen.findByText("In the library since Wed May 01 2024, updated Sun Jun 02 2024")
		).toBeVisible();
		expect(library.received).toEqual([
			expect.objectContaining({ protocolId: "p1", allowRepublish: false }),
		]);
	});

	it("P-36: after a publication it offers Update as soon as the protocol changes", async () => {
		useLibrary([]);
		await renderEditor();
		await userEvent.click((await ask("Publish")).getByRole("button", { name: "Publish" }));
		await button("Published");
		await button("Unpublish");
		await act(() => updateProtocol("p1", { description: "New" }));
		expect(await button("Update")).toBeEnabled();
	});

	it("P-36: Unpublish asks first, then takes the copy out of the library and offers Publish again", async () => {
		const library = useLibrary();
		await renderEditor();
		const question = await ask("Unpublish");
		await userEvent.click(question.getByRole("button", { name: "Cancel" }));
		expect(library.removed).toEqual([]);

		await userEvent.click((await ask("Unpublish")).getByRole("button", { name: "Unpublish" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(library.removed).toEqual([[COPY.id, "u1"]]);
		expect(screen.queryByText(/In the library since/)).toBeNull();
		const again = await ask("Publish");
		expect(again.getByRole("checkbox")).toBeChecked(); // a new publication (P-32)
		expect(await getProtocol("p1")).toBeDefined();
	});

	it("P-36: right after a publication, Unpublish offers Publish again too", async () => {
		useLibrary([]);
		await renderEditor();
		await userEvent.click((await ask("Publish")).getByRole("button", { name: "Publish" }));
		await userEvent.click((await ask("Unpublish")).getByRole("button", { name: "Unpublish" }));
		expect(await button("Publish")).toBeEnabled();
	});

	it("P-36: when the copy was updated elsewhere meanwhile, says so and asks about the one that is there now", async () => {
		const library = useLibrary();
		await renderEditor();
		const question = await ask("Unpublish");
		const NEW_ID = crypto.randomUUID();
		library.published = [{ ...COPY, id: NEW_ID }];
		library.fail = () =>
			HttpResponse.json(
				{ error: { code: "not_found", message: "It was changed" } },
				{ status: 404 }
			);
		await userEvent.click(question.getByRole("button", { name: "Unpublish" }));
		expect(await screen.findByText("It was changed")).toBeInTheDocument();
		library.fail = undefined;
		await flushIo();
		await userEvent.click(question.getByRole("button", { name: "Unpublish" }));
		await waitFor(() => expect(library.removed.at(-1)[0]).toBe(NEW_ID));
	});

	it("P-36: a protocol that can't be updated can still be unpublished", async () => {
		useLibrary();
		await renderEditor();
		await button("Update");
		await act(async () => {
			await hideTargetIn("p1", arms.id);
			await hideTargetIn("p1", back.id);
		});
		expect(await screen.findByText(/You can't update the published protocol/)).toBeVisible();
		expect(await button("Update")).toBeDisabled();
		expect(await button("Unpublish")).toBeEnabled();
	});

	it("P-36: with as many published as there can be, Publish is disabled with the reason, but Update isn't", async () => {
		const library = useLibrary([{ ...COPY, protocolId: "other" }], 1);
		await renderEditor();
		expect(await screen.findByText(/you have as many in the library as you can/)).toBeVisible();
		expect(await button("Publish")).toBeDisabled();
		library.published = [COPY];
		await act(() => queryClient.invalidateQueries());
		expect(await button("Update")).toBeEnabled();
	});

	it("P-36: doesn't ask before it is known what is published: a slow answer is waited for, and the box is right", async () => {
		const library = useLibrary();
		const { promise, resolve } = Promise.withResolvers();
		server.use(
			http.get("*/api/library/mine", async () => {
				await promise;
				return HttpResponse.json({ published: library.published, max: 5 });
			})
		);
		await renderEditor();
		await userEvent.click(await button("Publish"));
		expect(await button("Publish")).toHaveAttribute("aria-disabled", "true");
		expect(screen.queryByRole("alertdialog")).toBeNull();
		resolve();
		const question = within(
			await screen.findByRole("alertdialog", { name: "Update My protocol in the library?" })
		);
		expect(question.getByRole("checkbox")).not.toBeChecked();
	});

	it("P-36: one question at a time: Unpublish waits while Update asks what is published", async () => {
		useLibrary();
		await renderEditor();
		await button("Update");
		const { promise, resolve } = Promise.withResolvers();
		server.use(
			http.get("*/api/library/mine", async () => {
				await promise;
				return HttpResponse.json({ published: [COPY], max: 5 });
			})
		);
		await userEvent.click(await button("Update"));
		expect(await button("Unpublish")).toBeDisabled();
		resolve();
		expect(await screen.findByRole("alertdialog", { name: /^Update/ })).toBeVisible();
	});

	it("P-36: when what is published can't be loaded, an alert says so on Publish, and nothing is asked or sent", async () => {
		const library = useLibrary();
		server.use(http.get("*/api/library/mine", () => HttpResponse.error()));
		await renderEditor();
		await flushIo();
		expect(screen.queryByRole("alert")).toBeNull();
		await userEvent.click(await button("Publish"));
		expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(library.received).toEqual([]);

		server.use(
			http.get("*/api/library/mine", () => HttpResponse.json({ published: [COPY], max: 5 }))
		);
		await userEvent.click(await button("Publish"));
		expect(await screen.findByRole("alertdialog", { name: /^Update/ })).toBeVisible();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("P-36: asks what is published on each press, so a change on another device or a failed refresh can't mislead", async () => {
		const library = useLibrary([]);
		await renderEditor();
		await flushIo();
		library.published = [COPY]; // another device
		const update = await ask("Publish");
		expect(screen.getByRole("alertdialog")).toHaveAccessibleName(/^Update/);
		expect(update.getByRole("checkbox")).not.toBeChecked();
		await userEvent.click(update.getByRole("button", { name: "Cancel" }));

		server.use(http.get("*/api/library/mine", () => HttpResponse.error(), { once: true }));
		await userEvent.click(await button("Update"));
		expect(await screen.findByRole("alert")).toBeVisible();
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("P-36: asks again what is published once the connection is back", async () => {
		useLibrary();
		server.use(http.get("*/api/library/mine", () => HttpResponse.error(), { once: true }));
		await renderEditor();
		await flushIo();
		expect(await button("Publish")).toBeVisible();
		await act(async () => {
			onlineManager.setOnline(false);
			onlineManager.setOnline(true);
		});
		expect(await button("Update")).toBeEnabled();
	});

	it("P-36: offers Publish again when the answer to Unpublish was lost, or another device unpublished it", async () => {
		const library = useLibrary([]);
		await renderEditor();
		await userEvent.click((await ask("Publish")).getByRole("button", { name: "Publish" }));
		const question = await ask("Unpublish");
		library.published = [];
		library.fail = () => HttpResponse.error();
		await userEvent.click(question.getByRole("button", { name: "Unpublish" }));
		expect(await button("Publish")).toBeEnabled();

		library.fail = undefined;
		await userEvent.click((await ask("Publish")).getByRole("button", { name: "Publish" }));
		await button("Unpublish");
		await button("Published");
		library.published = [];
		await act(() => queryClient.invalidateQueries());
		expect(await button("Publish")).toBeEnabled();
	});
});

describe("Protocol editor, a protocol saved from the library", () => {
	// Before step 10 editing a public protocol saved a customized copy under a new id and the URL followed it. A saved
	// library protocol is now the user's own: edited in place.
	it("P-13: is edited in place: the id, the URL and the name stay", async () => {
		await startGuest();
		await withProtocol("5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4", { ...protocol, name: "Strength" });
		await renderApp("/protocols/5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4/edit");
		await userEvent.type(await screen.findByLabelText("Description"), " edited");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(async () =>
			expect((await getProtocol("5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4")).description).toBe(
				"Pull and push edited"
			)
		);
		expect(screen.getByLabelText("Name")).toHaveValue("Strength");
	});
});
