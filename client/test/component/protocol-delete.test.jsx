// Deleting protocols and targets, hidden targets and Add target (spec: protocols.md, P-6, P-17, P-19 to P-22). Written
// before the code (#160); #161 built the data deletion and hidden targets, #163 the dialogs and the editor's controls.
import { getProtocol, listSavedProtocols } from "@/data/protocols.ts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { NOW, SECRET, SQUATS, STRETCH, seedEntry, stored } from "./entry-support.js";
import { renderApp } from "./render.jsx";
import { startGuest, withProtocol } from "./seed.js";

const OWN = "00000000-0000-4000-8000-0000000000b1"; // squats, secret (hidden), stretch
const OTHER = "00000000-0000-4000-8000-0000000000b2"; // its own stretch, identical but for the id (ADR 0033)
const OTHER_STRETCH = { ...STRETCH, id: "00000000-0000-4000-8000-0000000000b3" };

// Two protocols and one entry for each of OWN's targets, today
const seed = async () => {
	await startGuest();
	await withProtocol(OWN, {
		name: "Own protocol",
		sources: [],
		targets: [SQUATS, SECRET, STRETCH],
	});
	await withProtocol(OTHER, { name: "Other protocol", sources: [], targets: [OTHER_STRETCH] });
	for (const t of [SQUATS, SECRET, STRETCH, OTHER_STRETCH])
		await seedEntry(NOW, t.id, { notes: `entry of ${t.name}` });
};
const names = async (id) => (await getProtocol(id)).targets.map((t) => t.name);
const askDialog = () => screen.findByRole("alertdialog");
const pressIn = (dialog, name) => userEvent.click(within(dialog).getByRole("button", { name }));
const rowOf = async (text) => (await screen.findByText(text)).closest(".card");
const notShown = (text) => {
	const element = screen.queryByText(text);
	if (element) expect(element).not.toBeVisible();
};

describe("Deleting a protocol (P-6)", () => {
	const openAsk = async () => {
		await seed();
		await renderApp("/protocols/private");
		await userEvent.click(
			within(await rowOf("Own protocol")).getByRole("button", { name: "Delete" })
		);
		return askDialog();
	};

	it("P-6: Delete asks with three choices; Cancel changes nothing", async () => {
		const ask = await openAsk();
		for (const name of ["Cancel", "Delete protocol, keep data", "Delete protocol and data"])
			expect(within(ask).getByRole("button", { name })).toBeVisible();
		expect(await getProtocol(OWN)).toBeTruthy(); // nothing happens before the choice

		await pressIn(ask, "Cancel");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(await names(OWN)).toEqual(["squats", "secret", "stretch"]);
		for (const t of [SQUATS, SECRET, STRETCH]) expect(await stored(NOW, t.id)).toBeTruthy();
		expect(screen.getByText("Own protocol")).toBeVisible();
	});

	it("P-6: Delete protocol, keep data keeps the targets' entries", async () => {
		const ask = await openAsk();
		await pressIn(ask, "Delete protocol, keep data");

		await waitFor(async () => expect(await getProtocol(OWN)).toBeFalsy());
		await waitFor(() => expect(screen.queryByText("Own protocol")).toBeNull());
		for (const t of [SQUATS, SECRET, STRETCH]) expect(await stored(NOW, t.id)).toBeTruthy();
	});

	it("P-6: Delete and data deletes every entry of its targets, and no other protocol's", async () => {
		const ask = await openAsk();
		await pressIn(ask, "Delete protocol and data");

		await waitFor(async () => expect(await getProtocol(OWN)).toBeFalsy());
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
		expect(await stored(NOW, SECRET.id)).toBeFalsy();
		expect(await stored(NOW, STRETCH.id)).toBeFalsy();
		expect(await stored(NOW, OTHER_STRETCH.id)).toBeTruthy(); // OTHER's own stretch
		expect(await getProtocol(OTHER)).toBeTruthy();
	});
});

describe("Protocol editor: Add target (P-17)", () => {
	const openEditor = async () => {
		await seed();
		await renderApp(`/protocols/${OWN}/edit`);
		await screen.findByRole("heading", { name: "Edit protocol" });
	};
	const modal = () => within(globalThis.document.querySelector(".modal"));

	it("P-17: Add target's Custom target adds one at the end and opens it", async () => {
		await openEditor();
		const add = screen.getByRole("button", { name: "Add target" });
		await userEvent.click(add);
		await userEvent.click(screen.getByRole("button", { name: "Custom target" }));
		await screen.findByRole("button", { name: "Metrics" }); // the target editor is open
		const name = screen.getByLabelText("name");
		await userEvent.clear(name);
		await userEvent.type(name, "calves");
		await userEvent.click(screen.getByRole("button", { name: "Metrics" }));
		await userEvent.click(screen.getByRole("button", { name: "New metric" }));
		await userEvent.click(modal().getByRole("button", { name: "Save" }));

		await waitFor(async () =>
			expect(await names(OWN)).toEqual(["squats", "secret", "stretch", "calves"])
		);
		const added = (await getProtocol(OWN)).targets.at(-1);
		expect(added.metrics.length + added.levels.length).toBeGreaterThan(0);
	});

	it("P-17: Cancel in the new target's editor discards the target", async () => {
		await openEditor();
		const before = globalThis.document.querySelectorAll(".card").length;
		await userEvent.click(screen.getByRole("button", { name: "Add target" }));
		await userEvent.click(screen.getByRole("button", { name: "Custom target" }));
		await screen.findByRole("button", { name: "Metrics" });
		await userEvent.click(modal().getByRole("button", { name: "Cancel" }));

		await waitFor(() => expect(globalThis.document.querySelector(".modal")).toBeNull());
		expect(await names(OWN)).toEqual(["squats", "secret", "stretch"]);
		expect(globalThis.document.querySelectorAll(".card")).toHaveLength(before);
	});

	it("P-19: at 30 targets, hidden ones included, Add target and Duplicate are disabled", async () => {
		await startGuest();
		const thirty = Array.from({ length: 30 }, (_, i) => ({
			...SQUATS,
			id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
			name: `t${i}`,
			...(i < 10 ? { hidden: true } : {}),
		}));
		await withProtocol(OWN, { name: "Full", sources: [], targets: thirty });
		await renderApp(`/protocols/${OWN}/edit`);
		await screen.findByRole("heading", { name: "Edit protocol" });

		expect(screen.getByRole("button", { name: "Add target" })).toBeDisabled();
		expect(within(await rowOf("t10")).getByRole("button", { name: "Duplicate" })).toBeDisabled();
	});
});

describe("Protocol editor: deleting a target (P-21)", () => {
	const openAsk = async (targetName) => {
		await seed();
		await renderApp(`/protocols/${OWN}/edit`);
		await userEvent.click(within(await rowOf(targetName)).getByRole("button", { name: "Delete" }));
		return askDialog();
	};

	it("P-21: Delete asks Cancel, Hide, Archive or Delete; Cancel no-op", async () => {
		const ask = await openAsk("squats");
		for (const name of ["Cancel", "Hide", "Archive", "Delete"])
			expect(within(ask).getByRole("button", { name })).toBeVisible();
		expect(await names(OWN)).toEqual(["squats", "secret", "stretch"]); // nothing happens before the choice

		await pressIn(ask, "Cancel");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(await names(OWN)).toEqual(["squats", "secret", "stretch"]);
		expect(await stored(NOW, SQUATS.id)).toBeTruthy();
	});

	it("P-21: Hide keeps the target in place, hidden, with its entries", async () => {
		const ask = await openAsk("squats");
		await pressIn(ask, "Hide");

		await waitFor(async () => expect((await getProtocol(OWN)).targets[0].hidden).toBe(true));
		expect(await names(OWN)).toEqual(["squats", "secret", "stretch"]);
		expect(await stored(NOW, SQUATS.id)).toBeTruthy();
		await waitFor(() => notShown("squats")); // listed only under Hidden, collapsed
	});

	it("P-21: Archive removes the target and keeps its entries", async () => {
		const ask = await openAsk("squats");
		await pressIn(ask, "Archive");

		await waitFor(async () => expect(await names(OWN)).toEqual(["secret", "stretch"]));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull()); // closes once the archive has committed
		expect(await stored(NOW, SQUATS.id)).toBeTruthy();
	});

	it("P-21: Delete removes the target and deletes its entries", async () => {
		const ask = await openAsk("squats");
		await pressIn(ask, "Delete");

		await waitFor(async () => expect(await names(OWN)).toEqual(["secret", "stretch"]));
		await waitFor(async () => expect(await stored(NOW, SQUATS.id)).toBeFalsy());
		expect(await stored(NOW, STRETCH.id)).toBeTruthy(); // other targets' entries stay
	});

	it("P-21: Delete deletes the target's entries and leaves another protocol's identical target alone", async () => {
		const ask = await openAsk("stretch");
		await pressIn(ask, "Delete");

		await waitFor(async () => expect(await names(OWN)).toEqual(["squats", "secret"]));
		await waitFor(async () => expect(await stored(NOW, STRETCH.id)).toBeFalsy());
		expect(await stored(NOW, OTHER_STRETCH.id)).toBeTruthy(); // OTHER's own stretch
	});
});

describe("Protocol editor: hidden targets (P-20, P-22)", () => {
	const openEditor = async () => {
		await seed();
		await renderApp(`/protocols/${OWN}/edit`);
		await screen.findByRole("heading", { name: "Edit protocol" });
	};

	it("P-20: hidden targets sit in a collapsed section; Show returns them", async () => {
		await openEditor();
		const toggle = screen.getByRole("button", { name: /^Hidden/ });
		expect(toggle).toHaveAttribute("aria-expanded", "false");
		notShown("secret");
		expect(screen.getByText("squats")).toBeVisible(); // the visible targets are listed as before

		await userEvent.click(toggle);
		expect(toggle).toHaveAttribute("aria-expanded", "true");
		const row = await rowOf("secret");
		expect(row).toBeVisible();
		await userEvent.click(within(row).getByRole("button", { name: "Show secret" }));

		await waitFor(async () => expect(await names(OWN)).toEqual(["squats", "stretch", "secret"]));
		expect((await getProtocol(OWN)).targets.at(-1).hidden).toBeFalsy();
	});

	it("P-22: Show restores a hidden target with its history", async () => {
		await openEditor();
		await userEvent.click(screen.getByRole("button", { name: /^Hidden/ }));
		await userEvent.click(
			within(await rowOf("secret")).getByRole("button", { name: "Show secret" })
		);

		await waitFor(async () => expect((await getProtocol(OWN)).targets.at(-1).name).toBe("secret"));
		expect((await stored(NOW, SECRET.id)).notes).toBe("entry of secret");
	});

	it("P-22: duplicating a protocol keeps its hidden targets hidden", async () => {
		await seed();
		await renderApp("/protocols/private");
		await userEvent.click(
			within(await rowOf("Own protocol")).getByRole("button", { name: "Duplicate" })
		);

		await screen.findByText("Own protocol (copy)");
		const copy = (await listSavedProtocols()).find((p) => p.name === "Own protocol (copy)");
		// The copy's targets have new ids (P-5), so find them by name
		expect(copy.targets.find((t) => t.name === SECRET.name).hidden).toBe(true);
		expect(copy.targets.find((t) => t.name === SQUATS.name).hidden).toBeFalsy();
	});
});
