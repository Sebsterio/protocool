// What every dialog does with the page behind it, Escape, the focus and navigation (A-8, #220). jsdom knows the `inert`
// attribute but not its effect: that Tab stays in the dialog is tested in test/e2e/dialogs.spec.js.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AskDialog } from "@/containers/modal/components";

import { getPath, renderAt, renderShell } from "./render.jsx";
import { savedProtocol, startGuest, target, withProtocol } from "./seed.js";
import { failWrites, holdWrites } from "./writes.js";

const P = "00000000-0000-4000-8000-0000000000a1";
const ARMS = target("00000000-0000-4000-8000-000000000001", "arms");
const BACK = target("00000000-0000-4000-8000-000000000002", "back");

const openEditor = async (targets = [ARMS, BACK]) => {
	await startGuest();
	await withProtocol(P, { name: "Mine", targets }, { current: true });
	await renderShell(`/protocols/${P}/edit`);
	await screen.findByText("arms");
};
const inRow = (text, name) =>
	within(screen.getByText(text).closest(".card")).getByRole("button", { name });
const closed = (role) => waitFor(() => expect(screen.queryByRole(role)).toBeNull());
const isInert = (element) => element.closest("[inert]") !== null;

describe("Dialogs", () => {
	it("A-8: the header and the page are inert while a dialog is open, the alert isn't", async () => {
		await openEditor();
		const page = screen.getByRole("main");
		const nav = screen.getByRole("navigation");
		await userEvent.click(inRow("arms", "Edit"));
		const dialog = await screen.findByRole("dialog");
		expect(isInert(page)).toBe(true);
		expect(isInert(nav)).toBe(true);
		expect(isInert(dialog)).toBe(false);
		expect(isInert(globalThis.document.getElementById("alert"))).toBe(false);

		await userEvent.keyboard("{Escape}");
		await closed("dialog");
		expect(isInert(page)).toBe(false);
		expect(isInert(nav)).toBe(false);
	});

	it("A-8: a dialog takes the focus, and gives it back when Escape closes it", async () => {
		await openEditor();
		const edit = inRow("arms", "Edit");
		await userEvent.click(edit);
		const dialog = await screen.findByRole("dialog");
		expect(dialog).toHaveFocus();
		await within(dialog).findByLabelText("name");
		await userEvent.keyboard("{Escape}");
		await closed("dialog");
		expect(edit).toHaveFocus();
	});

	it.each(["Hide", "Archive", "Delete"])(
		"#220: after %s removes the row that opened the dialog, the focus stays in the page",
		async (choice) => {
			await openEditor();
			await userEvent.click(inRow("arms", "Delete"));
			const ask = await screen.findByRole("alertdialog");
			await userEvent.click(within(ask).getByRole("button", { name: choice }));
			await closed("alertdialog");
			await waitFor(() => expect(screen.queryByText("arms")).toBeNull());
			await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
		}
	);

	it("#220: the same for Archive on a hidden target", async () => {
		await openEditor([ARMS, { ...BACK, hidden: true }]);
		await userEvent.click(screen.getByRole("button", { name: "Hidden (1)" }));
		await userEvent.click(screen.getByRole("button", { name: "Delete back" }));
		await userEvent.click(screen.getByRole("button", { name: "Archive" }));
		await closed("alertdialog");
		await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
	});

	it("A-8, A-22: a jump to another page closes a page's own confirmation when the page itself stays", async () => {
		const Page = () => {
			const [asking, setAsking] = useState(false);
			const navigate = useNavigate();
			return (
				<>
					<button onClick={() => setAsking(true)}>Ask</button>
					<button onClick={() => navigate(-1)}>Back</button>
					{asking && (
						<AskDialog title="Sure?" choices={[]} onCancel={() => setAsking(false)}>
							Text
						</AskDialog>
					)}
				</>
			);
		};
		await renderAt(Page, { url: ["/same", "/same"], path: "/same" });
		await userEvent.click(screen.getByRole("button", { name: "Ask" }));
		expect(await screen.findByRole("alertdialog")).toBeVisible();
		await userEvent.click(screen.getByRole("button", { name: "Back" }));
		await closed("alertdialog");
	});
});

// The browser's own history: the tests' router keeps its entries in memory, and doesn't see the dialogs' step either
describe("Back while a dialog is open (A-22)", () => {
	const { history } = globalThis;
	const isOnStep = () => !!history.state?.dialogStep;
	const popped = () =>
		new Promise((resolve) => globalThis.addEventListener("popstate", resolve, { once: true }));
	const pressBack = () =>
		act(async () => {
			const arrived = popped();
			history.back();
			await arrived;
		});
	const EDIT_PATH = `/protocols/${P}/edit`;
	const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

	beforeEach(() => history.pushState({ idx: 3, key: "page" }, ""));
	afterEach(() => waitFor(() => expect(isOnStep()).toBe(false)));

	const openTarget = async () => {
		await openEditor();
		await userEvent.click(inRow("arms", "Edit"));
		const dialog = await screen.findByRole("dialog");
		await within(dialog).findByLabelText("name");
		await waitFor(() => expect(isOnStep()).toBe(true));
		return dialog;
	};
	const nameIn = (dialog) => within(dialog).getByLabelText("name");
	const question = () => screen.findByRole("alertdialog", { name: "Save your changes?" });
	const choose = async (name) =>
		userEvent.click(within(await question()).getByRole("button", { name }));

	it("A-22: Back closes only the dialog, and the page stays", async () => {
		await openTarget();
		await pressBack();
		await closed("dialog");
		expect(getPath()).toBe(EDIT_PATH);
		// The app leaves the dialog's other steps by itself, a moment later
		await waitFor(() => expect(history.state).toEqual({ idx: 3, key: "page" }));
	});

	it("A-22: a dialog that closes in another way leaves no step behind, and Forward opens nothing", async () => {
		await openTarget();
		await userEvent.keyboard("{Escape}");
		await closed("dialog");
		await waitFor(() => expect(history.state).toEqual({ idx: 3, key: "page" }));

		const arrived = popped();
		history.forward();
		await arrived;
		await waitFor(() => expect(isOnStep()).toBe(false));
		expect(history.state).toEqual({ idx: 3, key: "page" });
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	// Chrome's Back would skip a step added before a touch, and leave the page
	it("A-22: after a Back that leaves the dialog open, only a touch adds steps again", async () => {
		const dialog = await openTarget();
		await waitFor(() => expect(history.state.dialogStep).toBe(3));
		await userEvent.type(nameIn(dialog), " v2");
		await pressBack();
		await question();
		await settle();
		expect(history.state.dialogStep).toBe(2);
		await choose("Keep editing");
		await waitFor(() => expect(history.state.dialogStep).toBe(3));
		await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await closed("dialog");
	});

	it("A-22: Forward does nothing while a dialog is open", async () => {
		const dialog = await openTarget();
		await userEvent.type(nameIn(dialog), " v2");
		await pressBack();
		await question();
		await settle();
		const arrived = popped(); // the step that Back left is still ahead
		await act(async () => {
			history.forward();
			await arrived;
		});
		await settle();
		expect(screen.getByRole("alertdialog")).toBeVisible();
		expect(nameIn(dialog)).toHaveValue("arms v2");
		await choose("Discard");
		await closed("dialog");
	});

	it("A-22: Back does nothing while the save runs, and the edits stay when it fails", async () => {
		const dialog = await openTarget();
		await userEvent.type(nameIn(dialog), " v2");
		const release = await holdWrites();
		failWrites();
		await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
		await pressBack();
		expect(screen.getByRole("dialog")).toBe(dialog);
		expect(screen.queryByRole("alertdialog")).toBeNull();
		await release();
		expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
		expect(nameIn(dialog)).toHaveValue("arms v2");
		await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await closed("dialog");
	});

	it("A-22, A-23: with unsaved edits Back asks, and the next Back closes only the question", async () => {
		const dialog = await openTarget();
		await userEvent.type(nameIn(dialog), " v2");
		await pressBack();
		expect(within(await question()).getByRole("button", { name: "Keep editing" })).toHaveFocus();
		await waitFor(() => expect(isOnStep()).toBe(true));
		await pressBack();
		await closed("alertdialog");
		expect(nameIn(dialog)).toHaveValue("arms v2");
		await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" })); // never asks
		await closed("dialog");
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect((await savedProtocol(P)).data.targets[0].name).toBe("arms");
	});

	it.each([
		["Escape", () => userEvent.keyboard("{Escape}")],
		["a press outside", () => userEvent.click(globalThis.document.querySelector(".modal__bg"))],
	])("A-23: %s asks too; Keep editing, Discard and Save do what they say", async (_, close) => {
		const dialog = await openTarget();
		await userEvent.type(nameIn(dialog), " v2");
		await close();
		await choose("Keep editing");
		await closed("alertdialog");
		expect(nameIn(dialog)).toHaveValue("arms v2");
		expect(nameIn(dialog)).toHaveFocus();
		await close();
		await choose("Discard");
		await closed("dialog");
		expect((await savedProtocol(P)).data.targets[0].name).toBe("arms");

		await userEvent.click(inRow("arms", "Edit"));
		const again = await screen.findByRole("dialog");
		await userEvent.type(await within(again).findByLabelText("name"), " v3");
		await close();
		await choose("Save");
		await closed("dialog");
		expect((await savedProtocol(P)).data.targets[0].name).toBe("arms v3");
	});

	it("A-23, P-25: Save in the question returns to the editor when it can't save", async () => {
		const dialog = await openTarget();
		await userEvent.clear(nameIn(dialog));
		await userEvent.type(nameIn(dialog), "back");
		await userEvent.keyboard("{Escape}");
		await choose("Save");
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Another target in this protocol has that name."
		);
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(nameIn(dialog)).toHaveValue("back");
		await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await closed("dialog");
	});

	it("A-23: doesn't ask after an edit that was taken back or a change of tab, nor for a blank new target", async () => {
		const dialog = await openTarget();
		await userEvent.type(nameIn(dialog), "x{Backspace}");
		await userEvent.click(within(dialog).getByRole("button", { name: "Levels" }));
		await userEvent.keyboard("{Escape}");
		await closed("dialog");
		await userEvent.click(screen.getByRole("button", { name: "Add target" }));
		await userEvent.click(screen.getByRole("button", { name: "Custom target" }));
		await screen.findByRole("dialog");
		await userEvent.keyboard("{Escape}");
		await closed("dialog");
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});
});
