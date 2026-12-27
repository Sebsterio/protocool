import { useModal } from "@/contexts/modal";
import { db } from "@/data/db.ts";
import { getMeta } from "@/data/meta.ts";
import { getCurrentProtocol, getProtocol } from "@/data/protocols.ts";
import { starterProtocol } from "@/data/starter-protocol.ts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";

import Tracker from "@/containers/tracker";

import { NOW, SQUATS, seedEntry, stored } from "./entry-support.js";
import { renderApp, renderAt, renderShell } from "./render.jsx";
import { startGuest, withProtocol } from "./seed.js";

const button = (name) => screen.findByRole("button", { name });
it("P-40, P-41: only the expanded description formats lists, preserving values, text and blank lines", async () => {
	await startGuest();
	await withProtocol("mine", {
		name: "Mine",
		description: "3. Start\n4. More\n- a\n- b\n\nA - sentence\n<img src=x>\n12. End",
		targets: [],
	});
	await renderApp("/protocols/private");
	const toggle = await button(/Show more.*Mine/);
	expect(toggle).toHaveAttribute("aria-expanded", "false");
	expect(screen.getByText("3. Start")).toBeVisible();
	await userEvent.click(toggle);
	expect(toggle).toHaveAttribute("aria-expanded", "true");
	const lists = screen.getAllByRole("list");
	expect(lists.map((l) => l.tagName)).toEqual(["OL", "UL", "OL"]);
	expect([...lists[0].children, ...lists[2].children].map((li) => li.value)).toEqual([3, 4, 12]);
	expect(lists[1].children).toHaveLength(2);
	const paragraph = screen.getByText(/A - sentence/);
	expect(paragraph.textContent).toBe("A - sentence\n<img src=x>");
	expect(paragraph.querySelector("img")).toBeNull();
	expect(paragraph).toHaveClass("description-paragraph");
	await userEvent.click(toggle);
	expect(screen.queryByRole("list")).toBeNull();
});

it("P-42, P-21: Cancel preserves edits, Reset syncs the latest starter, keeping history and the current protocol", async () => {
	await startGuest();
	const walking = starterProtocol.targets[0];
	await withProtocol("standard", {
		name: "Old",
		description: "Old version",
		targets: [SQUATS, { ...walking, hidden: true, levels: [] }],
	});
	await withProtocol(
		"00000000-0000-4000-8000-0000000000b1",
		{ name: "Mine", targets: [] },
		{ current: true }
	);
	for (const t of [walking, SQUATS]) await seedEntry(NOW, t.id, { notes: t.name });
	const before = await db.protocols.get("standard");
	await renderApp("/protocols/private");
	await userEvent.click(await button("Reset"));
	expect(await screen.findByRole("alertdialog", { name: "Reset Old?" })).toHaveTextContent(
		"This brings back the latest version of the starter protocol. Your changes to it are lost. Your entries are kept."
	);
	await userEvent.click(await button("Cancel"));
	expect(await db.protocols.get("standard")).toEqual(before);
	await userEvent.click(await button("Reset"));
	await userEvent.click(await button("Reset protocol"));
	await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	expect(await getProtocol("standard")).toEqual({ id: "standard", ...starterProtocol });
	expect((await getCurrentProtocol()).name).toBe("Mine");
	expect((await db.archivedTargets.toArray()).map((t) => t.data.target)).toEqual([SQUATS]);
	for (const t of [walking, SQUATS]) expect((await stored(NOW, t.id)).notes).toBe(t.name);
	const after = await db.protocols.get("standard");
	expect(after.hlc > before.hlc).toBe(true);
	expect((await db.outbox.get("protocol:standard")).hlc).toBe(after.hlc);
});

it("A-40: welcome links leave it available on return, Dismiss is local", async () => {
	await startGuest();
	await renderShell("/");
	const welcome = within((await screen.findByText("Welcome to Protocool!")).closest(".toast"));
	expect(welcome.getByText("Welcome to Protocool!").tagName).toBe("STRONG");
	expect(welcome.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
	await userEvent.click(welcome.getByRole("link", { name: "Protocols" }));
	await screen.findByText("Standard protocol");
	expect(await getMeta("welcomeEnded")).toBeUndefined();
	await userEvent.click(screen.getByRole("link", { name: "Tracker" }));
	await userEvent.click(await button("Dismiss"));
	await waitFor(() => expect(screen.queryByText("Welcome to Protocool!")).toBeNull());
	expect(await getMeta("welcomeEnded")).toBe(true);
});

it("A-40: even an entry outside the visible range ends the welcome for good", async () => {
	await startGuest();
	await seedEntry(-100, SQUATS.id, { notes: "Earlier" });
	expect(await getMeta("welcomeEnded")).toBe(true);
	await db.entries.clear();
	await renderApp("/");
	await screen.findByRole("grid");
	expect(screen.queryByText("Welcome to Protocool!")).toBeNull();
});

it("P-40: an empty description has no preview, a short one has no toggle", async () => {
	await startGuest();
	await withProtocol("empty", { name: "Empty", targets: [] });
	await withProtocol("short", { name: "Short", description: "- plain", targets: [] });
	await renderApp("/protocols/private");
	const empty = await screen.findByRole("group", { name: "Empty" });
	expect(empty.querySelector(".card-description")).toBeNull();
	const short = within(screen.getByRole("group", { name: "Short" }));
	expect(short.getByText("- plain")).toBeVisible();
	expect(short.queryByRole("button", { name: /Show more/ })).toBeNull();
});

it("A-40: welcome never takes focus, yields to Undo and isn't announced twice", async () => {
	await startGuest();
	const WithUndo = () => {
		const { showToast } = useModal();
		return (
			<>
				<button
					onClick={() =>
						showToast({
							date: "2026-12-27",
							targetId: "standard-walking",
							text: "Changed",
							undo: [],
						})
					}
				>
					Show Undo
				</button>
				<Tracker />
			</>
		);
	};
	await renderAt(WithUndo);
	const heading = "Welcome to Protocool!";
	const welcome = await screen.findByText(heading);
	expect(welcome.closest(".toast")).not.toContainElement(globalThis.document.activeElement);
	const region = globalThis.document.getElementById("announcer");
	await waitFor(() => expect(region).toHaveTextContent(heading));
	await userEvent.click(await button("Show Undo"));
	expect(await button("Undo")).toBeVisible();
	expect(screen.queryByText(heading)).toBeNull();
	await userEvent.click(await button("Dismiss"));
	expect(await screen.findByText(heading)).toBeVisible();
	expect(region).not.toHaveTextContent(heading);
});
