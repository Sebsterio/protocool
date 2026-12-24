// What an open editor edits (#214; ADR 0034, sections 2 and 3): the modal holds ids, each editor starts from the record
// as it is at the click, and its draft belongs to that record only. A record that changes or disappears elsewhere leaves
// the draft alone.
import {
	addTargetTo,
	deleteTargetFrom,
	updateProtocol,
	updateTarget,
} from "@/data/protocol-edits.ts";
import { deleteProtocol, getProtocol } from "@/data/protocols.ts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
	FUTURE,
	MEDIUM_LEVEL,
	NOW,
	PAST,
	PROTOCOL_ID,
	ROW,
	SQUATS,
	SQUATS_LINE,
	cellButton,
	entryOf,
	findEdit,
	fixToday,
	lineItems,
	openCell,
	setupTracker,
	stored,
} from "./entry-support.js";
import { renderApp } from "./render.jsx";
import { startGuest, target, withProtocol } from "./seed.js";
import { holdWrites } from "./writes.js";

const button = (scope, name) => within(scope).getByRole("button", { name });
const gone = (role) => waitFor(() => expect(screen.queryByRole(role)).toBeNull());
const TARGET_GONE = "This target was removed in another tab or on another device.";

describe("The Entry modal's draft", () => {
	fixToday();
	const BANNER = "Pick a day to copy to";
	const SEED = { details: [SQUATS_LINE], level: MEDIUM_LEVEL, notes: "Heavy day" };
	const source = [NOW, SQUATS.id, SEED];
	const notesOf = (dialog) => within(dialog).getByRole("textbox", { name: "Notes" });
	const pickFromSource = async (user, container, offset) => {
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.click(button(dialog, "Duplicate"));
		await screen.findByText(BANNER);
		await user.click(cellButton(container, offset, ROW.squats));
		return screen.findByRole("dialog");
	};

	it("#214: M-19: the same cell opened again starts from its entry, not from the dropped draft", async () => {
		const { container, user } = await setupTracker([source]);
		const first = await openCell(user, container, NOW, ROW.squats);
		await user.type(notesOf(first), ", dropped");
		await user.click(button(first, "Remove line 1"));
		await user.click(button(first, "Cancel"));
		await gone("dialog");

		const second = await openCell(user, container, NOW, ROW.squats);
		expect(notesOf(second)).toHaveValue("Heavy day");
		expect(lineItems(second)).toHaveLength(1);
	});

	it("#214: D-2: another destination starts from the source's saved entry, not from the last copy's draft", async () => {
		const { container, user } = await setupTracker([source]);
		const first = await pickFromSource(user, container, PAST);
		await user.type(notesOf(first), ", for yesterday");
		await user.click(button(first, "Cancel"));
		await gone("dialog");

		const second = await pickFromSource(user, container, FUTURE);
		expect(second).toHaveTextContent("Fri Dec 11 2026");
		expect(notesOf(second)).toHaveValue("Heavy day");
		await user.click(button(second, "Save"));
		await gone("dialog");
		expect((await stored(FUTURE, SQUATS.id)).notes).toBe("Heavy day");
		expect(await stored(PAST, SQUATS.id)).toBeUndefined();
	});

	it("#214: a target edited elsewhere doesn't rewrite the open modal", async () => {
		const { container, user } = await setupTracker([source]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(notesOf(dialog), ", edited");
		const levels = SQUATS.levels.slice(0, 1);
		await updateTarget(PROTOCOL_ID, SQUATS.id, { name: "lunges", metrics: [], levels });
		await screen.findByText("lunges"); // the grid has followed

		expect(within(dialog).getByText("squats")).toBeVisible();
		expect(lineItems(dialog)).toHaveLength(1);
		expect(notesOf(dialog)).toHaveValue("Heavy day, edited");
	});

	it.each([
		["target", () => deleteTargetFrom(PROTOCOL_ID, SQUATS.id)],
		["protocol", () => deleteProtocol(PROTOCOL_ID)],
	])(
		"#214: ADR 0032: the modal keeps its target when the %s is deleted elsewhere, and Save still writes",
		async (_what, remove) => {
			const { container, user } = await setupTracker([source]);
			const dialog = await openCell(user, container, NOW, ROW.squats);
			await user.type(notesOf(dialog), ", edited");
			await remove();
			// The grid has followed: only the modal still names the target
			await waitFor(() => expect(screen.getAllByText("squats")).toHaveLength(1));

			await user.click(button(dialog, "Save"));
			await gone("dialog");
			expect(await stored(NOW, SQUATS.id)).toEqual(
				entryOf(NOW, SQUATS.id, { ...SEED, notes: "Heavy day, edited" })
			);
		}
	);

	it("#214: a cell whose target was removed just before the click opens nothing, and the alert says why", async () => {
		const { container, user } = await setupTracker([source]);
		await user.click(cellButton(container, NOW, ROW.squats));
		const edit = await findEdit();
		const release = await holdWrites(() => deleteTargetFrom(PROTOCOL_ID, SQUATS.id));
		await user.click(edit);
		await release();

		expect(await screen.findByText(TARGET_GONE)).toBeVisible();
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("#214: M-12, M-13: a cell drawn as today's and opened after midnight follows the past day's rules", async () => {
		const { container, user } = await setupTracker([source]);
		vi.setSystemTime(new Date(2026, 11, 11, 0, 1));
		const dialog = await openCell(user, container, NOW, ROW.squats);

		expect(dialog).toHaveTextContent("Thu Dec 10 2026");
		expect(within(dialog).queryByRole("switch")).toBeNull();
		expect(button(dialog, "Add log")).toBeVisible();
		expect(within(dialog).queryByRole("button", { name: "Add plan" })).toBeNull();
	});
});

describe("The target editor's draft", () => {
	const P = "00000000-0000-4000-8000-0000000000c1";
	const ARMS = target("00000000-0000-4000-8000-0000000000c2", "arms");
	const BACK = target("00000000-0000-4000-8000-0000000000c3", "back");

	const openPage = async () => {
		await startGuest();
		await withProtocol(P, { name: "Mine", targets: [ARMS, BACK] });
		await renderApp(`/protocols/${P}/edit`);
		await screen.findByRole("heading", { name: "Edit Protocol" });
	};
	const names = async () => (await getProtocol(P)).targets.map((t) => t.name);
	const editButton = (text) => button(screen.getByText(text).closest(".snippet"), "Edit");
	const nameField = () => within(screen.getByRole("dialog")).findByLabelText("name");
	const pressInMenu = (name) => userEvent.click(button(screen.getByRole("dialog"), name));

	it("#214: opening another target while an editor is open starts fresh; no draft reaches another target", async () => {
		await openPage();
		await userEvent.click(editButton("arms"));
		await userEvent.type(await nameField(), " v2");
		// Until A-8 makes the page inert (#220), the keyboard can still reach this button
		await userEvent.click(editButton("back"));
		await waitFor(async () => expect(await nameField()).toHaveValue("back"));

		await userEvent.type(await nameField(), " row");
		await pressInMenu("Save");
		await gone("dialog");
		expect(await names()).toEqual(["arms", "back row"]);
	});

	it("#214: P-17: Cancel discards a new target, and Add target starts blank again", async () => {
		await openPage();
		for (let i = 0; i < 2; i++) {
			await userEvent.click(screen.getByRole("button", { name: "Add target" }));
			expect(screen.getByRole("heading", { name: "Add Target" })).toBeVisible();
			expect(await nameField()).toHaveValue("");
			await userEvent.type(await nameField(), "legs");
			await pressInMenu("Cancel");
			await gone("dialog");
		}
		expect(await names()).toEqual(["arms", "back"]);
	});

	it("#214: P-30: a change made elsewhere doesn't rewrite the open editor", async () => {
		await openPage();
		await userEvent.click(editButton("arms"));
		await nameField();
		await updateTarget(P, ARMS.id, { name: "biceps" });
		await updateProtocol(P, { name: "Theirs" });
		await addTargetTo(P, { ...BACK, id: "00000000-0000-4000-8000-0000000000c4", name: "legs" });
		await screen.findByText("legs"); // the page has followed
		expect(await nameField()).toHaveValue("arms");
	});

	it("#214: starts from the target as it is at the click, not as it was drawn", async () => {
		await openPage();
		const release = await holdWrites(() => updateTarget(P, ARMS.id, { name: "biceps" }));
		await userEvent.click(editButton("arms"));
		await release();
		expect(await nameField()).toHaveValue("biceps");
	});

	it("#214: a target removed just before the click closes the editor, and the alert says why", async () => {
		await openPage();
		const release = await holdWrites(() => deleteTargetFrom(P, ARMS.id));
		await userEvent.click(editButton("arms"));
		await release();
		expect(await screen.findByText(TARGET_GONE)).toBeVisible();
		await gone("dialog");
	});
});
