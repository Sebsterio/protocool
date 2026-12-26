// What follows a write waits until the write has committed on the device (#212, audit A1-02; ADR 0034, section 4): the
// Entry modal, the toast's Undo, the library preview and deleting a protocol. Until then everything in the dialog
// or the toast is blocked; a failed write leaves it as it was, with the reason in the alert, and it can be tried again.
// The writes are held or failed, not timed. The protocol editor and the target editor: protocol-edits.test.jsx.
import { AlertProvider } from "@/contexts/alert.tsx";
import { ModalProvider, useModal } from "@/contexts/modal.tsx";
import { db } from "@/data/db.ts";
import {
	deleteProtocol,
	getCurrentProtocol,
	getProtocol,
	listSavedProtocols,
} from "@/data/protocols.ts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";

import {
	LIGHT,
	MEDIUM_LEVEL,
	NOW,
	PAST,
	ROW,
	SQUATS,
	SQUATS_LINE,
	TODAY,
	cellButton,
	clearCell,
	entryOf,
	findEdit,
	fixToday,
	levelButton,
	openCell,
	seedEntry,
	setupTracker,
	stored,
} from "./entry-support.js";
import { getPath, renderApp } from "./render.jsx";
import { startGuest, target, withProtocol } from "./seed.js";
import { server } from "./server.js";
import { countEntryWrites, failWrites, holdWrites } from "./writes.js";

const button = (scope, name) => within(scope).getByRole("button", { name });
const outside = () => globalThis.document.querySelector(".modal__bg");
const alert = () => screen.queryByRole("alert");
const gone = (role) => waitFor(() => expect(screen.queryByRole(role)).toBeNull());

// Every input and button in the dialog or the toast
const expectBlocked = (element) => {
	const controls = element.querySelectorAll("button, input, textarea, select");
	expect(controls.length).toBeGreaterThan(0);
	for (const control of controls) expect(control).toBeDisabled();
};
// The other ways to close a dialog. `fireEvent` too: userEvent skips what a browser wouldn't click
const tryToLeave = async () => {
	await userEvent.keyboard("{Escape}");
	fireEvent.click(outside());
};

describe("The Entry modal", () => {
	fixToday();

	const SEED = { details: [SQUATS_LINE], level: MEDIUM_LEVEL, notes: "before" };
	const EDITED = { ...SEED, notes: "before, edited" };
	const notes = () => within(screen.getByRole("dialog")).getByRole("textbox", { name: "Notes" });

	const openEdited = async () => {
		const { container, user } = await setupTracker([[NOW, SQUATS.id, SEED]]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(notes(), ", edited");
		return { user, dialog };
	};
	const saved = async () => {
		await gone("dialog");
		expect(await screen.findByRole("status")).toHaveTextContent("Saved squats"); // M-28
	};
	const picking = async (kind) => {
		expect(await screen.findByText(`Pick a day to ${kind} to`)).toBeVisible();
		expect(screen.queryByRole("dialog")).toBeNull();
	};
	const tapped = { levelId: LIGHT.id, intensity: LIGHT.intensity, recovery: 0, done: true };

	// The action, what it stores, and what follows it
	const ACTIONS = [
		["M-20", "Done", (d) => button(d, "Done"), EDITED, saved],
		["M-20", "Escape", null, EDITED, saved],
		["M-12", "a level tap", (d) => levelButton(d, "Light"), { ...EDITED, level: tapped }, saved],
		["M-14", "None", (d) => button(d, "None"), { ...EDITED, level: null }, saved],
		["D-1", "Duplicate", (d) => button(d, "Duplicate"), EDITED, () => picking("copy")],
		["D-1", "Move", (d) => button(d, "Move"), EDITED, () => picking("move")],
	];
	const act = (user, dialog, control) =>
		control ? user.dblClick(control(dialog)) : user.keyboard("{Escape}{Escape}");
	const expectStored = async (data) =>
		expect(await stored(NOW, SQUATS.id)).toEqual(entryOf(NOW, SQUATS.id, data));

	it.each(ACTIONS)(
		"%s: #212: %s blocks the modal until its write commits, moves on only then, and writes once",
		async (_id, _name, control, result, followUp) => {
			const { dialog, user } = await openEdited();
			const release = await holdWrites();
			const writes = countEntryWrites();
			await act(user, dialog, control);

			expect(screen.getByRole("dialog")).toBe(dialog);
			expect(notes()).toHaveValue(EDITED.notes);
			expectBlocked(dialog);
			await tryToLeave();
			expect(screen.getByRole("dialog")).toBe(dialog);
			expect(screen.queryByRole("status")).toBeNull(); // no pick banner yet
			expect(writes).toHaveLength(0);

			await release();
			await followUp();
			await expectStored(result);
			expect(writes.length).toBeLessThanOrEqual(2); // leaving the notes, and closing
			expect(alert()).toBeNull();
		}
	);

	const question = () => screen.findByRole("alertdialog", { name: "Your last edits aren't saved" });

	it.each(ACTIONS)(
		"%s, M-30: when %s can't store the edits, it asks: Cancel keeps them, Try again stores them",
		async (_id, name, control, result, followUp) => {
			const { dialog, user } = await openEdited();
			const recover = failWrites();
			await act(user, dialog, control);

			const first = await question();
			expect(first).toHaveTextContent("disk full");
			expect(button(first, "Cancel")).toHaveFocus();
			await user.click(button(first, "Cancel"));
			await gone("alertdialog");
			expect(notes()).toHaveValue(EDITED.notes);
			expect(notes()).toBeEnabled();
			expect(screen.queryByRole("status")).toBeNull();
			await expectStored(SEED);

			// The cleared level is one of the edits that are still there
			await act(user, dialog, name === "None" ? (d) => button(d, "Done") : control);
			const second = await question();
			recover();
			await user.click(button(second, "Try again"));
			await followUp();
			await gone("alertdialog");
			await expectStored(result);
			expect(alert()).toBeNull();
		}
	);

	it("M-15, M-30: a typed custom level that closing couldn't store can still be changed back", async () => {
		const { dialog, user } = await openEdited();
		await user.click(button(dialog, "Custom"));
		const intensity = within(dialog).getByRole("spinbutton", { name: "Intensity" });
		await user.clear(intensity);
		await user.type(intensity, "8");
		const recover = failWrites();
		await user.click(button(dialog, "Done"));
		await user.click(button(await question(), "Cancel"));
		expect(intensity).toHaveValue("8");
		await user.clear(intensity);
		await user.type(intensity, "2");
		recover();
		await user.click(button(dialog, "Done"));
		await gone("dialog");
		await expectStored(EDITED);
	});

	it("M-23, M-30: after a Mark done that failed, closing doesn't store what was typed in Custom", async () => {
		const planned = { intensity: 4, recovery: 3, done: false };
		const seed = { ...SEED, details: [{ ...SQUATS_LINE, done: false }] }; // with only logs it would be done (M-32)
		const { container, user } = await setupTracker([[NOW, SQUATS.id, { ...seed, level: planned }]]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const intensity = within(dialog).getByRole("spinbutton", { name: "Intensity" });
		await user.clear(intensity);
		await user.type(intensity, "8");
		const recover = failWrites();
		await user.click(button(dialog, "Mark done"));
		await user.click(button(await question(), "Cancel"));
		recover();
		await user.click(button(dialog, "Done"));
		await gone("dialog");
		await expectStored({ ...seed, level: { ...planned, done: true } });
	});

	it("M-30: Try again stores a typed custom level", async () => {
		const { dialog, user } = await openEdited();
		await user.click(button(dialog, "Custom"));
		const intensity = within(dialog).getByRole("spinbutton", { name: "Intensity" });
		await user.clear(intensity);
		await user.type(intensity, "8");
		const recover = failWrites();
		await user.click(button(dialog, "Done"));
		const failed = await question();
		recover();
		await user.click(button(failed, "Try again"));
		await gone("dialog");
		await expectStored({ ...EDITED, level: { intensity: 8, recovery: 1, done: true } });
	});

	it("M-30: Close without saving closes the modal and leaves the entry as it was", async () => {
		const { user } = await openEdited();
		failWrites();
		await user.keyboard("{Escape}");
		await user.click(button(await question(), "Close without saving"));
		await gone("dialog");
		await gone("alertdialog");
		await expectStored(SEED);
		expect(screen.queryByRole("status")).toBeNull();
	});
});

describe("The Undo toast (M-17)", () => {
	fixToday();

	const SEED = { details: [SQUATS_LINE], notes: "deleted by mistake" };
	const toast = () => screen.queryByRole("status");

	const deleteOne = async (others = []) => {
		const setup = await setupTracker([[NOW, SQUATS.id, SEED], ...others]);
		// Only the clock and the timeouts are faked (the fake IndexedDB needs the rest); time still advances by itself
		vi.useRealTimers();
		vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(TODAY);
		await clearCell(setup.user, setup.container, NOW, ROW.squats);
		await screen.findByRole("status");
		return setup;
	};
	const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

	it("M-17: #212: the toast stays, blocked, until the restore commits, also past its 10 seconds", async () => {
		const { user, seeded } = await deleteOne();
		const release = await holdWrites();
		const writes = countEntryWrites();
		await user.dblClick(button(toast(), "Undo"));

		expectBlocked(toast());
		await wait(11_000);
		expect(toast()).toHaveTextContent("Deleted squats, Thu Dec 10 2026");
		expectBlocked(toast());
		expect(writes).toHaveLength(0);

		await release();
		await waitFor(() => expect(toast()).toBeNull());
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
		expect(writes).toHaveLength(1);
	});

	it("M-17: #212: when the restore can't be written, the toast stays usable for 10 more seconds", async () => {
		const { user, seeded } = await deleteOne();
		await wait(8000);
		const recover = failWrites();
		await user.click(button(toast(), "Undo"));

		expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
		await waitFor(() => expect(button(toast(), "Undo")).toBeEnabled());
		expect(button(toast(), "Dismiss")).toBeEnabled();
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
		await wait(8000);
		expect(toast()).toHaveTextContent("Deleted squats, Thu Dec 10 2026");

		recover();
		await user.click(button(toast(), "Undo"));
		await waitFor(() => expect(toast()).toBeNull());
		expect(await stored(NOW, SQUATS.id)).toEqual(seeded[0]);
		expect(alert()).toBeNull();
	});

	const focusOn = (element) => act(() => element.focus());

	it("#220: a dismissed toast gives the focus back to where it came from", async () => {
		const { user, container } = await deleteOne();
		const cell = cellButton(container, NOW, ROW.squats);
		focusOn(cell);
		focusOn(button(toast(), "Dismiss"));
		await user.keyboard("{Enter}");
		expect(toast()).toBeNull();
		expect(cell).toHaveFocus();
	});

	it("#220: the focus goes to the page when the toast is undone and nothing else had it", async () => {
		const { user } = await deleteOne();
		// The app's page, which this harness leaves out
		const main = globalThis.document.createElement("main");
		main.tabIndex = -1;
		globalThis.document.body.append(main);
		act(() => globalThis.document.activeElement.blur());
		focusOn(button(toast(), "Undo"));
		await user.keyboard("{Enter}");
		await waitFor(() => expect(toast()).toBeNull());
		// React gives the focus back just after it has removed the toast
		await waitFor(() => expect(main).toHaveFocus());
		main.remove();
	});

	it("#220: over a dialog, the toast belongs to it and leaves it the focus when it goes", async () => {
		const { user, container } = await deleteOne();
		const dialog = await openCell(user, container, NOW - 1, ROW.squats);
		const owned = dialog.getAttribute("aria-owns").split(" ");
		expect(owned.some((id) => globalThis.document.getElementById(id).contains(toast()))).toBe(true);
		// It didn't come from anywhere that could take it back
		act(() => globalThis.document.activeElement.blur());
		focusOn(button(toast(), "Dismiss"));
		await user.keyboard("{Enter}"); // it doesn't expire while the keyboard is in it (M-17)
		expect(toast()).toBeNull();
		expect(dialog).toHaveFocus();
	});

	it("#220: a toast that goes leaves the focus alone when it is elsewhere", async () => {
		const { container } = await deleteOne();
		focusOn(button(toast(), "Dismiss"));
		const cell = cellButton(container, NOW, ROW.squats);
		focusOn(cell);
		await wait(11_000);
		expect(toast()).toBeNull();
		expect(cell).toHaveFocus();
	});

	it("M-17: #212: after a failed restore the toast still closes by itself", async () => {
		const { container, user } = await deleteOne();
		failWrites();
		await user.click(button(toast(), "Undo"));
		await screen.findByRole("alert");
		await waitFor(() => expect(button(toast(), "Undo")).toBeEnabled());
		await user.hover(cellButton(container, NOW, ROW.squats));
		focusOn(cellButton(container, NOW, ROW.squats)); // jsdom takes a clicked button for one that the keyboard reached
		await wait(11_000);
		expect(toast()).toBeNull();
	});

	it("#212: the entry's cell can't be opened during the restore, so a failure keeps the toast", async () => {
		const { user } = await deleteOne();
		const edit = await findEdit();
		const release = await holdWrites();
		const recover = failWrites();
		await user.click(button(toast(), "Undo"));
		await user.click(edit);
		expect(toast()).toHaveTextContent("Deleted squats, Thu Dec 10 2026"); // a cell being opened hides its toast at once
		await release();

		await screen.findByRole("alert");
		await waitFor(() => expect(button(toast(), "Undo")).toBeEnabled());
		expect(screen.queryByRole("dialog")).toBeNull();

		// Both work again; the cell is still selected
		recover();
		await user.click(edit);
		expect(within(await screen.findByRole("dialog")).getByText("Add entry")).toBeVisible();
	});

	it("#212: a dialog under the toast is blocked during the restore, and keeps its draft", async () => {
		const { container, user } = await deleteOne([[PAST, SQUATS.id, { notes: "other" }]]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), ", edited");
		const release = await holdWrites();
		await user.click(button(toast(), "Undo"));
		expectBlocked(dialog);
		await tryToLeave();
		await release();

		await waitFor(() => expect(toast()).toBeNull());
		const notes = within(dialog).getByRole("textbox", { name: "Notes" });
		await waitFor(() => expect(notes).toBeEnabled());
		expect(notes).toHaveValue("other, edited");
	});

	it("#212: another Clear's toast replaces this one", async () => {
		const { container, user } = await deleteOne([[PAST, SQUATS.id, { notes: "other" }]]);
		await user.click(cellButton(container, PAST, ROW.squats));
		const clear = await screen.findByRole("button", { name: "Clear" });
		await waitFor(() => expect(clear).not.toHaveAttribute("aria-disabled", "true"));
		const release = await holdWrites();
		await user.click(clear);
		expect(toast()).toHaveTextContent("Deleted squats, Thu Dec 10 2026");
		await release();

		await waitFor(() => expect(toast()).toHaveTextContent("Deleted squats, Wed Dec 09 2026"));
		await waitFor(() => expect(button(toast(), "Undo")).toBeEnabled());
		expect(await stored(NOW, SQUATS.id)).toBeFalsy();
	});

	// Its timer can still fire between the second toast appearing and React's cleanup of the first one
	it("M-17: #212: the first toast's timer can't remove the toast of a second Delete", async () => {
		const first = { date: "2026-12-10", targetId: SQUATS.id, text: "First" };
		const second = { date: "2026-12-09", targetId: SQUATS.id, text: "Second" };
		const Toasts = () => {
			const { toast, showToast, dismissToast } = useModal();
			return (
				<>
					<p>Toast: {toast?.text ?? "none"}</p>
					<button onClick={() => showToast(first)}>Show first</button>
					<button onClick={() => showToast(second)}>Show second</button>
					<button onClick={() => dismissToast(first)}>First runs out</button>
					<button onClick={() => dismissToast(second)}>Second runs out</button>
				</>
			);
		};
		render(
			<AlertProvider>
				<ModalProvider>
					<Toasts />
				</ModalProvider>
			</AlertProvider>
		);
		for (const [name, shown] of [
			["Show first", "First"],
			["Show second", "Second"],
			["First runs out", "Second"],
			["Second runs out", "none"],
		]) {
			fireEvent.click(screen.getByRole("button", { name }));
			expect(screen.getByText(`Toast: ${shown}`)).toBeVisible();
		}
	});

	it("D-3: #212: the confirmation is blocked during the restore", async () => {
		const { container, user } = await deleteOne([
			[PAST, SQUATS.id, { notes: "source" }],
			[NOW, "00000000-0000-4000-8000-000000000003", { notes: "occupied" }], // stretch
		]);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		await user.click(button(dialog, "Duplicate"));
		await screen.findByText("Pick a day to copy to");
		await user.click(cellButton(container, NOW, ROW.stretch));
		const ask = await screen.findByRole("alertdialog");
		const release = await holdWrites();
		await user.click(screen.getByRole("button", { name: "Undo" }));
		expectBlocked(ask);
		await tryToLeave();
		expect(ask).toBeVisible();
		await release();
		await waitFor(() => expect(button(ask, "Replace")).toBeEnabled());
	});
});

describe("The library preview (P-12)", () => {
	const ID = "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4";
	const listed = {
		id: ID,
		name: "Strength 5x5",
		author: "Bob",
		publishedAt: "2024-05-01T00:00:00.000Z",
	};
	const openPreview = async () => {
		server.use(
			http.get("*/api/library/summaries", () =>
				HttpResponse.json([{ ...listed, targets: [{ name: "arms", icon: "arms" }] }])
			),
			http.get(`*/api/library/${ID}`, () =>
				HttpResponse.json({
					...listed,
					description: "Five sets of five",
					allowRepublish: true,
					sources: [],
					targets: [target("7d2e3f4a-5b6c-4d7e-8f80-91a2b3c4d5e6", "arms")],
				})
			)
		);
		await startGuest();
		await renderApp("/protocols/public");
		await userEvent.click(await screen.findByRole("button", { name: "View" }));
		const dialog = await screen.findByRole("dialog");
		await within(dialog).findByText("Five sets of five");
		return dialog;
	};
	const ACTIONS = [
		["Save", "/protocols/public", "standard"],
		["Activate", "/protocols/private", ID],
	];

	it.each(ACTIONS)(
		"P-12: #212: %s blocks the preview until its write commits, and moves on only then",
		async (name, path, current) => {
			const dialog = await openPreview();
			const release = await holdWrites();
			await userEvent.dblClick(button(dialog, name));

			expectBlocked(dialog);
			await tryToLeave();
			expect(screen.getByRole("dialog")).toBe(dialog);
			expect(getPath()).toBe("/protocols/public");

			await release();
			await gone("dialog");
			expect((await getProtocol(ID)).name).toBe("Strength 5x5");
			expect((await getCurrentProtocol()).id).toBe(current);
			expect(getPath()).toBe(path);
		}
	);

	it.each(ACTIONS)(
		"P-12: #212: when %s can't be written, the preview stays with the reason, and a retry works",
		async (name, path, current) => {
			const dialog = await openPreview();
			const recover = failWrites();
			await userEvent.click(button(dialog, name));

			expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
			expect(screen.getByRole("dialog")).toBe(dialog);
			expect(button(dialog, name)).toBeEnabled();
			expect(button(dialog, name)).toHaveFocus();
			expect(getPath()).toBe("/protocols/public");
			expect(await getProtocol(ID)).toBeUndefined();

			recover();
			await userEvent.click(button(dialog, name));
			await gone("dialog");
			expect((await getCurrentProtocol()).id).toBe(current);
			expect(await getProtocol(ID)).toBeTruthy();
			expect(getPath()).toBe(path);
		}
	);
});

describe("Deleting a protocol from the Private list (P-6, P-7)", () => {
	const MINE = "00000000-0000-4000-8000-0000000000d1";
	const ARMS = target("00000000-0000-4000-8000-0000000000d2", "arms");

	// `opener` is the button that opens the dialog: Reset for the only saved protocol that isn't the starter
	const openAsk = async (opener) => {
		await startGuest();
		await withProtocol(MINE, { name: "Mine", targets: [ARMS] }, { current: true });
		if (opener === "Reset") await deleteProtocol("standard");
		await seedEntry(NOW, ARMS.id, { notes: "an entry" });
		await renderApp("/protocols/private");
		const row = (await screen.findByText("Mine")).closest(".card");
		await userEvent.click(button(row, opener));
		return screen.findByRole("alertdialog");
	};
	const CHOICES = [
		["Delete", "Delete protocol, keep data", true],
		["Delete", "Delete protocol and data", false],
		["Reset", "Delete protocol, keep data", true],
		["Reset", "Delete protocol and data", false],
	];
	const expectDeleted = async (keepsData) => {
		expect((await listSavedProtocols()).map((p) => p.name)).toEqual(["Standard protocol"]);
		expect(!!(await stored(NOW, ARMS.id))).toBe(keepsData);
	};

	it.each(CHOICES)(
		"P-6, P-7: #212: %s, then %s: the dialog is blocked until the write commits, and closes only then",
		async (opener, choice, keepsData) => {
			const ask = await openAsk(opener);
			const release = await holdWrites();
			await userEvent.dblClick(button(ask, choice));

			expectBlocked(ask);
			await tryToLeave();
			expect(screen.getByRole("alertdialog")).toBe(ask);

			await release();
			await gone("alertdialog");
			await expectDeleted(keepsData);
		}
	);

	it.each(CHOICES)(
		"P-6, P-7: #212: %s, then %s: when it can't be written, the dialog stays, and a retry works",
		async (opener, choice, keepsData) => {
			const ask = await openAsk(opener);
			const before = await db.protocols.toArray();
			const recover = failWrites();
			await userEvent.click(button(ask, choice));

			expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
			expect(screen.getByRole("alertdialog")).toBe(ask);
			expect(button(ask, choice)).toBeEnabled();
			expect(button(ask, choice)).toHaveFocus();
			expect(await db.protocols.toArray()).toEqual(before);
			expect(await stored(NOW, ARMS.id)).toBeTruthy();

			recover();
			await userEvent.click(button(ask, choice));
			await gone("alertdialog");
			await expectDeleted(keepsData);
		}
	);
});

// Where it sits on the screen, and the pointer, are tested in a browser: test/e2e/alert.spec.js
describe("The alert over an open dialog (#211, step 5)", () => {
	fixToday();

	const failSave = async () => {
		const { container, user } = await setupTracker();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		const notes = within(dialog).getByRole("textbox", { name: "Notes" });
		await user.type(notes, "my draft");
		const recover = failWrites();
		await user.click(button(dialog, "Add log")); // stored at once (M-30)
		await screen.findByRole("alert");
		const dismiss = screen.getByRole("button", { name: "Dismiss message" });
		return { user, dialog, notes, recover, dismiss };
	};

	it("#211: is announced, and belongs to the dialog for assistive technology", async () => {
		const { dialog } = await failSave();
		expect(alert()).toHaveTextContent(/^disk full$/);
		// Not under the page that `aria-modal` hides
		const owned = globalThis.document.getElementById(
			dialog.getAttribute("aria-owns").split(" ")[0]
		);
		expect(owned).toContainElement(alert());
	});

	it.each([
		["a click", (user, x) => user.click(x)],
		[
			"the keyboard",
			async (user, x) => {
				// Tab goes round the page, so it gets there from anywhere
				for (let i = 0; i < 50 && globalThis.document.activeElement !== x; i++) await user.tab();
				expect(x).toHaveFocus();
				await user.keyboard("{Enter}");
			},
		],
	])("#211: dismissing it with %s keeps the dialog and its draft", async (_how, dismissWith) => {
		const { user, dialog, notes, recover, dismiss } = await failSave();
		await dismissWith(user, dismiss);

		expect(alert()).toBeNull();
		expect(screen.getByRole("dialog")).toBe(dialog);
		expect(notes).toHaveValue("my draft");
		expect(dialog).toContainElement(globalThis.document.activeElement); // the focus isn't lost with the button

		recover();
		await user.click(button(dialog, "Done"));
		await gone("dialog");
		expect((await stored(NOW, SQUATS.id)).notes).toBe("my draft");
	});

	it("#211: a retry takes it away, and a second failure with the same reason is announced again", async () => {
		const { user, dialog } = await failSave();
		const first = alert();
		const release = await holdWrites();
		await user.click(button(dialog, "Add log"));
		await waitFor(() => expect(alert()).toBeNull());
		await release();

		expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
		expect(first).not.toBeInTheDocument(); // a new element, which is what gets announced
	});

	it("A-8: Escape still closes a confirmation that has the alert above it", async () => {
		await startGuest();
		await withProtocol("p1", { name: "Mine", targets: [] });
		await renderApp("/protocols/private");
		const row = (await screen.findByText("Mine")).closest(".card");
		await userEvent.click(button(row, "Delete"));
		const ask = await screen.findByRole("alertdialog");
		failWrites();
		await userEvent.click(button(ask, "Delete protocol, keep data"));
		await screen.findByRole("alert");
		const owned = globalThis.document.getElementById(ask.getAttribute("aria-owns").split(" ")[0]);
		expect(owned).toContainElement(alert());
		await waitFor(() => expect(button(ask, "Cancel")).toBeEnabled());

		await userEvent.keyboard("{Escape}");
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(alert()).toHaveTextContent("disk full");
	});
});
