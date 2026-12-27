// The protocol preview (shown in the modal over the Protocols page; container: containers/protocol-preview).
import { useCommit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import { getProtocol } from "@/data/protocols.ts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { ProtocolPreview } from "@/containers/protocol-preview";

import { renderAt } from "./render.jsx";
import { startGuest } from "./seed.js";
import { server } from "./server.js";

const LIBRARY_ID = "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4";
const protocol = {
	id: LIBRARY_ID,
	name: "Strength 5x5",
	author: "Bob",
	description: "Five sets of five",
	publishedAt: "2024-05-01T12:00:00.000Z", // noon: the page shows the local date
	allowRepublish: true,
	sources: [
		{
			id: "7d2e3f4a-5b6c-4d7e-8f80-91a2b3c4d5e6",
			name: "Starting strength",
			author: "Cleo",
			allowRepublish: true,
		},
	],
	targets: [
		{
			id: "6c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5",
			name: "squat",
			icon: "quads",
			levels: [{ id: "l1", label: "Heavy", intensity: 3, recovery: 2 }],
			metrics: [{ id: "d1", label: "kg", type: "number", default: 60 }],
		},
	],
};

const { id, name, author, publishedAt } = protocol;
const summary = { id, name, author, publishedAt, targets: [{ name: "squat", icon: "quads" }] };

beforeEach(() =>
	server.use(http.get(`*/api/library/${LIBRARY_ID}`, () => HttpResponse.json(protocol)))
);

const renderPreview = async () => {
	await startGuest();
	const Preview = () => <ProtocolPreview summary={summary} {...useCommit()} />;
	await renderAt(Preview, {
		url: "/protocols/public",
	});
	await screen.findByText("Five sets of five");
};

describe("Protocol preview", () => {
	it("P-12, P-14: shows the protocol with its author, publication date and sources, and offers to save and activate it", async () => {
		await renderPreview();

		expect(screen.getByRole("heading", { name: "Strength 5x5" })).toBeVisible();
		expect(screen.getByText("Five sets of five")).toBeVisible();
		expect(screen.getByText(/Bob/)).toBeVisible();
		expect(screen.getByRole("list", { name: "Imported from" })).toHaveTextContent(
			"Starting strength, by Cleo"
		);
		expect(screen.getByText(/Wed May 01 2024/)).toBeVisible();
		expect(screen.getByRole("heading", { name: "squat" })).toBeVisible();
		expect(screen.getByText("Heavy")).toBeVisible();
		expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
		expect(screen.getByRole("button", { name: "Activate" })).toBeEnabled();
	});

	it("P-12, P-13: saves the protocol under the library copy's id, with new target ids", async () => {
		await renderPreview();

		await userEvent.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(async () => expect((await getProtocol(LIBRARY_ID))?.name).toBe("Strength 5x5"));
		const targets = (await getProtocol(LIBRARY_ID)).targets;
		expect(targets.map((t) => t.name)).toEqual([protocol.targets[0].name]);
		expect(targets[0].id).not.toBe(protocol.targets[0].id);
	});

	it("P-12: shows 'Saved' (disabled) for a protocol that is already saved", async () => {
		await renderPreview();
		await userEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(await screen.findByRole("button", { name: "Saved" })).toBeDisabled();
	});

	it("P-12, A-8: Back closes the preview", async () => {
		await startGuest();
		const Opener = () => {
			const { openModal } = useModal();
			return <button onClick={() => openModal({ mode: "protocol", summary })}>View</button>;
		};
		await renderAt(Opener, { url: "/protocols/public" });
		await userEvent.click(screen.getByRole("button", { name: "View" }));
		const dialog = await screen.findByRole("dialog");
		await userEvent.click(await within(dialog).findByRole("button", { name: "Back" }));
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("A-7: exposes the scrollable details as a focusable, named region (#115)", async () => {
		await renderPreview();

		const region = screen.getByRole("region", { name: "Protocol details" });
		expect(region).toHaveAttribute("tabindex", "0");
		region.focus();
		expect(region).toHaveFocus();
	});
});

it("P-41: the public preview keeps line breaks, renders lists and treats HTML as text", async () => {
	const description = "Five sets of five\n\n- <b>plain</b>\n12. Reset\nNotes\n**literal**";
	server.use(
		http.get(`*/api/library/${LIBRARY_ID}`, () => HttpResponse.json({ ...protocol, description }))
	);
	await renderPreview();
	const item = screen.getByText("<b>plain</b>");
	expect(item.closest("ul")).toBeVisible();
	expect(item.querySelector("b")).toBeNull();
	expect(screen.getByText("Reset").closest("li")).toHaveAttribute("value", "12");
	expect(screen.getByText(/literal/).textContent).toBe("Notes\n**literal**");
});
