// Add target's list of ready-made targets (spec: protocols.md, P-17, P-39).
import { addTargetTo } from "@/data/protocol-edits.ts";
import { getProtocol } from "@/data/protocols.ts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { renderApp } from "./render.jsx";
import { startGuest, target, withProtocol } from "./seed.js";
import { failWrites } from "./writes.js";

const P = "00000000-0000-4000-8000-0000000000a1";
const uuid = (n) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const fill = (count) => Array.from({ length: count }, (_, i) => target(uuid(i), `t${i}`));

const names = async () => (await getProtocol(P)).targets.map((t) => t.name);
const dialog = () => within(screen.getByRole("dialog", { name: "Add targets" }));
const box = (name) => dialog().getByRole("checkbox", { name });
const press = (name) => userEvent.click(dialog().getByRole("button", { name }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

const open = async (
	targets = [target(uuid(0), "chest"), target(uuid(1), "Yoga", { hidden: true })]
) => {
	await startGuest();
	await withProtocol(P, { name: "Mine", targets });
	await renderApp(`/protocols/${P}/edit`);
	await userEvent.click(await screen.findByRole("button", { name: "Add target" }));
};

describe("Add target's ready-made targets (P-39)", () => {
	it("P-39: adds the ticked ones at the end, in the order they were ticked, filled in", async () => {
		await open();
		expect(dialog().getByRole("button", { name: "Add" })).toBeDisabled();
		for (const name of ["Squat", "Cycling", "Back", "Squat"]) await userEvent.click(box(name));
		await press("Add 2");
		await closed();
		expect(await names()).toEqual(["chest", "Yoga", "Cycling", "Back"]);
		const added = (await getProtocol(P)).targets[2];
		expect(added).toMatchObject({
			icon: "cycling",
			description: "Outside or on a stationary bike.",
		});
		expect(added.metrics.map((m) => m.label)).toEqual(["mins", "km"]);
	});

	it("P-39: ticks stay through a search and another category", async () => {
		await open();
		await userEvent.click(box("Squat"));
		await press("Cardio");
		expect(dialog().getByRole("button", { name: "Cardio" })).toHaveFocus();
		expect(dialog().queryByRole("checkbox", { name: "Squat" })).toBeNull();
		await userEvent.click(box("Cycling"));
		await press("All");
		await userEvent.type(dialog().getByLabelText("Search"), "squat");
		expect(box("Squat")).toBeChecked();
		await press("Add 2");
		await closed();
		expect(await names()).toEqual(["chest", "Yoga", "Squat", "Cycling"]);
	});

	it("P-39: says when a search finds nothing", async () => {
		await open();
		await userEvent.type(dialog().getByLabelText("Search"), "qwerty");
		expect(dialog().getByText(/^No ready-made target matches/)).toHaveRole("status");
	});

	it("P-25, P-39: a target that the protocol has, hidden or not, can't be ticked", async () => {
		await open();
		for (const name of ["Chest", "Yoga"]) {
			expect(box(name)).toBeDisabled();
			expect(box(name)).toHaveAccessibleDescription("Already in this protocol");
		}
		expect(box("Back")).toBeEnabled();
	});

	it("P-19, P-39: no more can be ticked than the protocol has room for", async () => {
		await open(fill(28));
		await userEvent.click(box("Chest"));
		expect(box("Back")).toBeEnabled();
		await userEvent.click(box("Back"));
		expect(box("Squat")).toBeDisabled();
		expect(dialog().getByText("A protocol holds at most 30 targets.")).toBeVisible();
		await userEvent.click(box("Back"));
		expect(box("Squat")).toBeEnabled();
	});

	it("P-39: one that got into the protocol meanwhile isn't added again", async () => {
		await open();
		await userEvent.click(box("Back"));
		await userEvent.click(box("Squat"));
		await addTargetTo(P, target(uuid(9), "back"));
		await waitFor(() => expect(box("Back")).toBeDisabled());
		await press("Add 1");
		await closed();
		expect(await names()).toEqual(["chest", "Yoga", "back", "Squat"]);
	});

	it("#213, P-39: a failed write keeps the list and its ticks", async () => {
		await open();
		await userEvent.click(box("Back"));
		const recover = failWrites();
		await press("Add 1");
		expect(await screen.findByText(/disk full/)).toBeVisible();
		expect(box("Back")).toBeChecked();
		recover();
		await press("Add 1");
		await closed();
		expect(await names()).toEqual(["chest", "Yoga", "Back"]);
	});

	it("P-17, A-8: a custom target's editor gives the focus back to Add target", async () => {
		await open();
		await press("Custom target");
		await screen.findByRole("heading", { name: "Add Target" });
		await userEvent.keyboard("{Escape}");
		await closed();
		expect(screen.getByRole("button", { name: "Add target" })).toHaveFocus();
	});

	it("P-39: Custom target waits until nothing is ticked", async () => {
		await open();
		await userEvent.click(box("Back"));
		expect(dialog().getByRole("button", { name: "Custom target" })).toBeDisabled();
		await userEvent.click(box("Back"));
		expect(dialog().getByRole("button", { name: "Custom target" })).toBeEnabled();
	});

	it("P-39: Cancel, Escape and a press outside add nothing", async () => {
		await open();
		await userEvent.click(box("Back"));
		await press("Cancel");
		await closed();
		await userEvent.click(screen.getByRole("button", { name: "Add target" }));
		expect(box("Back")).not.toBeChecked();
		await userEvent.click(box("Back"));
		await userEvent.keyboard("{Escape}");
		await closed();
		await userEvent.click(screen.getByRole("button", { name: "Add target" }));
		await userEvent.click(box("Back"));
		await userEvent.click(globalThis.document.querySelector(".modal__bg"));
		await closed();
		expect(await names()).toEqual(["chest", "Yoga"]);
	});
});
