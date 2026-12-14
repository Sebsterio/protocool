// What every dialog does with the page behind it, Escape, the focus and navigation (A-8, #220). jsdom knows the `inert`
// attribute but not its effect: that Tab stays in the dialog is tested in test/e2e/dialogs.spec.js.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { useNavigate } from "react-router";
import { describe, expect, it } from "vitest";

import { AskDialog } from "@/containers/modal/components";

import { renderAt, renderShell } from "./render.jsx";
import { startGuest, target, withProtocol } from "./seed.js";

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
	within(screen.getByText(text).closest(".snippet")).getByRole("button", { name });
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

	it("A-8: a dialog takes the focus, and gives it back when Escape closes it without saving", async () => {
		await openEditor();
		const edit = inRow("arms", "Edit");
		await userEvent.click(edit);
		const dialog = await screen.findByRole("dialog");
		expect(dialog).toHaveFocus();
		await userEvent.type(await within(dialog).findByLabelText("name"), " v2");

		await userEvent.keyboard("{Escape}");
		await closed("dialog");
		expect(edit).toHaveFocus();
		expect(screen.getByText("arms")).toBeVisible();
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

	it("A-8: Back closes a page's own confirmation when the page itself stays", async () => {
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
