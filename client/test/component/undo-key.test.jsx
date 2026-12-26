// Ctrl+Z for the last step (spec: tracker.md, M-33). While the toast shows, and which keys count: entry-modal.test.jsx.
import { useModal } from "@/contexts/modal";
import { resetAppearance, saveAppearance } from "@/data/appearance.ts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { Link, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Tracker from "@/containers/tracker";

import {
	NOW,
	ROW,
	SQUATS,
	STRETCH,
	cellButton,
	clearCell,
	findEdit,
	fixToday,
	holdCellRead,
	line,
	openCell,
	pressDone,
	seedEntry,
	seedTracker,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";
import { renderAt, renderShell } from "./render.jsx";
import { holdWrites } from "./writes.js";

fixToday();
beforeEach(() => {
	saveAppearance({ cellHeight: 3 });
	// Each look at the clock comes a second after the last one, so that no press counts as a double press
	let now = 0;
	vi.spyOn(performance, "now").mockImplementation(() => (now += 1000));
});
afterEach(() => {
	vi.restoreAllMocks();
	resetAppearance();
});

const squats = () => stored(NOW, SQUATS.id);
const stretch = () => stored(NOW, STRETCH.id);
const toast = () => screen.queryByRole("status");
const bar = () => screen.getByRole("region", { name: /^Quick actions: / });
const button = (scope, name) => within(scope).getByRole("button", { name });
const press = async (user) => {
	await user.keyboard("{Control>}z{/Control}");
	await settleIo();
};
const clear = async (user, container, row) => {
	await clearCell(user, container, NOW, row);
	await screen.findByText(/^Deleted/, { selector: ".toast__text" });
	await settleIo();
};
const dismiss = (user) => user.click(button(toast(), "Dismiss"));
const seed = [NOW, SQUATS.id, { details: [line({ "m-sets": 3 })], notes: "kept" }];

it("M-33: the last step can be undone after its toast has gone, and a message says so", async () => {
	const { container, user, seeded } = await setupTracker([seed]);
	await clear(user, container, ROW.squats);
	await dismiss(user);
	await press(user);
	expect(await squats()).toEqual(seeded[0]);
	expect(toast()).toHaveTextContent("Undone: squats, Thu Dec 10.");
	expect(within(toast()).queryByRole("button", { name: "Undo" })).toBeNull();
});

it("M-33: only one step back: a second Ctrl+Z does nothing", async () => {
	const { container, user, seeded } = await setupTracker([
		seed,
		[NOW, STRETCH.id, { notes: "other" }],
	]);
	await clear(user, container, ROW.stretch);
	await clear(user, container, ROW.squats);
	await press(user);
	expect(await squats()).toEqual(seeded[0]);
	await press(user);
	expect(await squats()).toEqual(seeded[0]);
	expect(await stretch()).toBeFalsy();
});

it("M-33: opening and closing the cell without an edit keeps the step", async () => {
	const { container, user, seeded } = await setupTracker([seed]);
	await clear(user, container, ROW.squats);
	await pressDone(user, await openCell(user, container, NOW, ROW.squats));
	await press(user);
	expect(await squats()).toEqual(seeded[0]);
});

it.each([
	[
		"Level",
		async (user) => {
			await user.click(button(bar(), "Level"));
			await user.click(button(bar(), /^Light/));
		},
	],
	[
		"Log/Plan",
		async (user) => {
			await user.click(button(bar(), "Log/Plan"));
			await user.click(button(bar(), "Save line"));
		},
	],
	[
		"Note",
		async (user) => {
			await user.click(button(bar(), "Note"));
			await user.type(within(bar()).getByRole("textbox", { name: "Note" }), " more");
			await user.click(button(bar(), /^Save/));
		},
	],
])("M-33: %s in the quick bar is a step without a toast", async (_, act) => {
	const { container, user, seeded } = await setupTracker([
		seed,
		[NOW, STRETCH.id, { notes: "other" }],
	]);
	// An older step in another cell, which must stay as it is
	await clear(user, container, ROW.stretch);
	await dismiss(user);
	await user.click(cellButton(container, NOW, ROW.squats));
	await settleIo();
	await act(user);
	await waitFor(async () => expect(await squats()).not.toEqual(seeded[0]));
	await settleIo();
	expect(toast()).toBeNull();

	cellButton(container, NOW, ROW.squats).focus();
	await press(user);
	expect(await squats()).toEqual(seeded[0]);
	expect(await stretch()).toBeFalsy();
	expect(toast()).toHaveTextContent("Undone: squats");
});

it("M-33: a toast about an older step doesn't name the key, and stays when the key undoes the last one", async () => {
	const { container, user, seeded } = await setupTracker([
		seed,
		[NOW, STRETCH.id, { notes: "other" }],
	]);
	await clear(user, container, ROW.stretch);
	expect(toast()).toHaveTextContent("Ctrl+Z undoes it");
	await user.click(cellButton(container, NOW, ROW.squats));
	await settleIo();
	await user.click(button(bar(), "Log/Plan"));
	await user.click(button(bar(), "Save line"));
	await waitFor(() => expect(toast()).not.toHaveTextContent("Ctrl+Z"));

	await press(user);
	expect(await squats()).toEqual(seeded[0]);
	expect(toast()).toHaveTextContent("Deleted stretch");
	await user.click(button(toast(), "Undo"));
	await waitFor(async () => expect(await stretch()).toEqual(seeded[1]));
});

it("M-33, M-17: a changed cell is said in the alert when a toast with Undo is in the way", async () => {
	const { container, user } = await setupTracker([seed, [NOW, STRETCH.id, { notes: "other" }]]);
	await clear(user, container, ROW.stretch);
	await user.click(cellButton(container, NOW, ROW.squats));
	await settleIo();
	await user.click(button(bar(), "Log/Plan"));
	await user.click(button(bar(), "Save line"));
	await settleIo();
	await seedEntry(NOW, SQUATS.id, { notes: "newer" });
	await press(user);
	expect(screen.getByRole("alert")).toHaveTextContent("Undo restored nothing");
	expect(toast()).toHaveTextContent("Deleted stretch");
	expect((await squats()).notes).toBe("newer");
});

it.each(["Duplicate", "Move"])(
	"M-33, D-1: the edits stored before a pick for %s are the last step, not an older one",
	async (name) => {
		const { container, user, seeded } = await setupTracker([
			seed,
			[NOW, STRETCH.id, { notes: "other" }],
		]);
		await clear(user, container, ROW.stretch);
		await dismiss(user);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), "!");
		await user.click(button(dialog, name));
		await screen.findByText(/^Pick a day to/);
		expect((await squats()).notes).toBe("kept!");
		await press(user);
		expect(await squats()).toEqual(seeded[0]);
		expect(await stretch()).toBeFalsy();
	}
);

it("M-33: Ctrl+Z does nothing while a cell is read, whose modal would show what it replaced", async () => {
	const { container, user } = await setupTracker([seed]);
	await clear(user, container, ROW.squats);
	await dismiss(user);
	const read = holdCellRead();
	await user.click(await findEdit()); // the cell is still selected
	await user.keyboard("{Control>}z{/Control}");
	await read.release();
	expect(within(await screen.findByRole("dialog")).getByText("Add entry")).toBeVisible();
	expect(await squats()).toBeFalsy();
});

// The bar's Edit is disabled meanwhile; the guard in `openCell` is a second one behind it
it("M-33: the cell can't be opened while Ctrl+Z restores it", async () => {
	const { container, user, seeded } = await setupTracker([seed]);
	await clear(user, container, ROW.squats);
	await dismiss(user);
	const edit = await findEdit();
	const release = await holdWrites();
	await user.keyboard("{Control>}z{/Control}");
	await user.click(edit);
	await release();
	await settleIo();
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(await squats()).toEqual(seeded[0]);
});

it("M-33, M-17: a step whose cell has changed since restores nothing, and the message says so", async () => {
	const { container, user } = await setupTracker([seed]);
	await clear(user, container, ROW.squats);
	await dismiss(user);
	await seedEntry(NOW, SQUATS.id, { notes: "newer" });
	await press(user);
	expect((await squats()).notes).toBe("newer");
	expect(toast()).toHaveTextContent("Undo restored nothing");
	await dismiss(user);
	await press(user);
	expect(toast()).toBeNull();
});

it("M-33: Ctrl+Z works only on the Tracker, and there again after a visit to another page", async () => {
	await seedTracker();
	const seeded = [await seedEntry(...seed)];
	const { container } = await renderShell("/");
	const user = userEvent.setup({ delay: null });
	await screen.findByRole("grid");
	await settleIo();
	await clear(user, container, ROW.squats);
	await user.click(screen.getByRole("link", { name: "Settings" }));
	await screen.findByRole("region", { name: "Messages" });
	expect(screen.getByText(/^Deleted squats/)).not.toHaveTextContent("Ctrl+Z");
	await press(user);
	expect(await squats()).toBeFalsy();
	await user.click(screen.getByRole("link", { name: "Tracker" }));
	await screen.findByRole("grid");
	await settleIo();
	await press(user);
	expect(await squats()).toEqual(seeded[0]);
});

describe("M-33, M-28: a modal that goes while its note has changed elsewhere", () => {
	const context = { closeModal: null };
	const Probe = () => {
		const { closeModal } = useModal();
		useEffect(() => {
			context.closeModal = closeModal;
		}, [closeModal]);
		return <Link to="/away">Away</Link>;
	};
	const Page = () => (
		<>
			<Probe />
			<Tracker />
		</>
	);

	it.each([
		["without closing itself", () => act(() => context.closeModal())],
		[
			"with its page",
			async (user) => {
				await user.click(screen.getByRole("link", { name: "Away" }));
				await user.click(screen.getByRole("link", { name: "Back" }));
			},
		],
	])("%s: Ctrl+Z takes back only its own edits", async (_, leave) => {
		await seedTracker();
		await seedEntry(...seed);
		await seedEntry(NOW, STRETCH.id, { notes: "other" });
		const { container } = await renderAt(
			() => (
				<Routes>
					<Route path="/" element={<Page />} />
					<Route path="/away" element={<Link to="/">Back</Link>} />
				</Routes>
			),
			{ url: "/", path: "*" }
		);
		const user = userEvent.setup({ delay: null });
		await screen.findByRole("grid");
		await settleIo();
		await clear(user, container, ROW.stretch);
		await dismiss(user);

		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), " mine");
		await user.tab();
		await waitFor(async () => expect((await squats()).notes).toBe("kept mine"));
		const { details } = await squats();
		await seedEntry(NOW, SQUATS.id, { details, notes: "THEIRS" });
		await settleIo();
		await user.click(button(dialog, "Remove line 1"));
		await settleIo();
		expect(await squats()).toMatchObject({ details: [], notes: "THEIRS" });
		await leave(user);
		await screen.findByRole("grid");
		await settleIo();

		await press(user);
		expect(await squats()).toMatchObject({ details, notes: "THEIRS" });
		expect(await stretch()).toBeFalsy();
	});
});
