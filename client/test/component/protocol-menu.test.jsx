// The protocol editor (route "/protocols/:protocolId/edit", main container: containers/protocol-menu).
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

describe("Protocol editor, publishing (#121)", () => {
	const askToPublish = async () => {
		await userEvent.click(screen.getByRole("button", { name: "Publish" }));
		return within(await screen.findByRole("alertdialog"));
	};
	const publish = async () =>
		userEvent.click((await askToPublish()).getByRole("button", { name: "Publish" }));

	const LIB_ID = "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4";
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
		const received = [];
		server.use(
			http.post("*/api/library", async ({ request }) => {
				received.push(await request.json());
				return HttpResponse.json({ id: LIB_ID }, { status: 201 });
			})
		);
		await renderEditor();
		let ask = await askToPublish();
		const choice = () => ask.getByRole("checkbox", { name: "Allow others to republish" });
		expect(choice()).toBeChecked();
		await userEvent.click(choice());
		await userEvent.click(ask.getByRole("button", { name: "Cancel" }));
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(received).toEqual([]);

		ask = await askToPublish();
		expect(choice()).toBeChecked();
		await userEvent.click(choice());
		await userEvent.click(ask.getByRole("button", { name: "Publish" }));
		await screen.findByRole("button", { name: "Published" });
		expect(received.map(({ allowRepublish }) => allowRepublish)).toEqual([false]);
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
		const targets = Array.from({ length: 40 }, (_, i) => ({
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
		let received;
		server.use(
			http.post("*/api/library", async ({ request }) => {
				received = await request.json();
				return HttpResponse.json({ id: "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4" }, { status: 201 });
			})
		);
		await renderEditor();
		await publish();

		const published = await screen.findByRole("button", { name: "Published" });
		// Not `disabled`, which would drop the focus that the question gave back
		expect(published).toHaveAttribute("aria-disabled", "true");
		expect(published).toHaveFocus();
		await userEvent.click(published);
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(received.protocol).toMatchObject({ name: "My protocol", description: "Pull and push" });
		expect(received.allowRepublish).toBe(true);
		expect(received.id).toBeUndefined();
		expect(received.protocol.targets.map((f) => f.id)).toEqual(["standard-arms", "standard-back"]);
	});

	it("P-31: publishes the protocol as it is when Publish is pressed, not as the page last showed it", async () => {
		let received;
		server.use(
			http.post("*/api/library", async ({ request }) => {
				received = await request.json();
				return HttpResponse.json({ id: "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4" }, { status: 201 });
			})
		);
		await renderEditor();
		const release = await holdWrites(() =>
			updateProtocol("p1", { description: "Changed elsewhere" })
		);
		await publish();
		await release();

		expect(await screen.findByRole("button", { name: "Published" })).toBeVisible();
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
