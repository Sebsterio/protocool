// Edits in the protocol editor, the target editor and the delete dialog apply to the protocol as it is now, and wait for
// the local commit (#213, ADR 0034 sections 2 and 4). "Meanwhile" is a write from another tab that this page hasn't seen
// yet (`holdWrites`).
import { db } from "@/data/db.ts";
import {
	addTargetTo,
	deleteTargetFrom,
	hideTargetIn,
	updateProtocol,
	updateTarget,
} from "@/data/protocol-edits.ts";
import { deleteProtocol, getProtocol } from "@/data/protocols.ts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { NOW, seedEntry, stored } from "./entry-support.js";
import { renderApp } from "./render.jsx";
import { startAccount, startGuest, target, user, withProtocol } from "./seed.js";
import { countProtocolWrites, failWrites, holdWrites } from "./writes.js";

const P = "00000000-0000-4000-8000-0000000000c1";
const ARMS = target("00000000-0000-4000-8000-0000000000c2", "arms");
const BACK = target("00000000-0000-4000-8000-0000000000c3", "back");

const PROTOCOL_GONE = /This protocol was deleted in another tab or on another device/;
const TARGET_GONE = /This target was removed in another tab or on another device/;

const openEditor = async (targets = [ARMS, BACK], { signedIn = false } = {}) => {
	await (signedIn ? startAccount() : startGuest());
	await withProtocol(P, { name: "Mine", description: "Old text", targets });
	await renderApp(`/protocols/${P}/edit`, { user: signedIn ? user : null });
	await screen.findByRole("heading", { name: "Edit protocol" });
};
const saved = () => getProtocol(P);
const names = async () => (await saved()).targets.map((t) => t.name);
const record = () => db.protocols.get(P);
const nameField = () => screen.getByLabelText("Name");
const descriptionField = () => screen.getByLabelText("Description");
const button = (name) => screen.getByRole("button", { name });
const rowOf = (text) => within(screen.getByText(text).closest(".card"));
const pressOn = (text, name) => userEvent.click(rowOf(text).getByRole("button", { name }));
const outside = () => globalThis.document.querySelector(".modal__bg");

// The target editor, in the modal over the page
const menu = () => within(screen.getByRole("dialog"));
const openTarget = async (name = "arms") => {
	await pressOn(name, "Edit");
	await screen.findByRole("heading", { name: "Edit Target" });
};
const pressInMenu = (name) => userEvent.click(menu().getByRole("button", { name }));
const menuField = (name) => menu().getByLabelText(name);
const menuClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("The protocol editor's Save (P-15)", () => {
	it("P-15, P-21: a rename keeps a target hidden meanwhile", async () => {
		await openEditor();
		await userEvent.type(nameField(), " v2");
		const release = await holdWrites(() => hideTargetIn(P, ARMS.id));
		await userEvent.click(button("Save"));
		await release();

		await waitFor(async () => expect((await saved()).name).toBe("Mine v2"));
		expect((await saved()).targets[0]).toMatchObject({ name: "arms", hidden: true });
	});

	it("P-15: saves only the edited field, so a rename made meanwhile stays", async () => {
		await openEditor();
		await userEvent.type(screen.getByLabelText("Description"), ", new text");
		const release = await holdWrites(() => updateProtocol(P, { name: "Theirs" }));
		await userEvent.click(button("Save"));
		await release();

		await waitFor(async () => expect((await saved()).description).toBe("Old text, new text"));
		expect((await saved()).name).toBe("Theirs");
		await waitFor(() => expect(nameField()).toHaveValue("Theirs"));
		expect(button("Save")).toBeDisabled();
	});

	it("P-15: an untouched field follows a change made elsewhere, and the form stays clean", async () => {
		await openEditor();
		await updateProtocol(P, { name: "Theirs" });
		await waitFor(() => expect(nameField()).toHaveValue("Theirs"));
		expect(button("Save")).toBeDisabled();
		expect(button("Cancel")).toBeDisabled();
	});

	it.each([
		["a space added to the name", "name", "", " "],
		["another name typed and taken back", "name", "x", "{Backspace}"],
		["another description typed and taken back", "description", "x", "{Backspace}"],
	])(
		"P-15: %s isn't an edit, so Save keeps a change made elsewhere",
		async (_what, field, before, after) => {
			const fields = { name: nameField, description: descriptionField };
			const ours = { name: "Mine", description: "Old text" };
			const theirs = { name: "Theirs", description: "Their text" };
			const other = field === "name" ? "description" : "name";
			await openEditor();
			await userEvent.type(fields[field](), before || after);
			// The untouched field shows when the page has seen the other tab's write
			await updateProtocol(P, theirs);
			await waitFor(() => expect(fields[other]()).toHaveValue(theirs[other]));
			if (before) await userEvent.type(fields[field](), after);
			expect(fields[field]().value.trim()).toBe(ours[field]); // what is typed stays on screen until Save
			await userEvent.type(fields[other](), ", and mine");
			await userEvent.click(button("Save"));

			await waitFor(async () => expect((await saved())[other]).toBe(`${theirs[other]}, and mine`));
			expect((await saved())[field]).toBe(theirs[field]);
			await waitFor(() => expect(fields[field]()).toHaveValue(theirs[field]));
			expect(button("Save")).toBeDisabled();
		}
	);

	it("P-15: after another tab saved the same text, going back to the old name is an edit", async () => {
		await openEditor();
		await userEvent.type(nameField(), "x");
		expect(button("Save")).toBeEnabled();
		await updateProtocol(P, { name: "Minex" });
		await waitFor(() => expect(button("Save")).toBeDisabled()); // clean: nothing left to save
		await userEvent.type(nameField(), "{Backspace}");
		await userEvent.click(button("Save"));

		await waitFor(async () => expect((await saved()).name).toBe("Mine"));
		expect(nameField()).toHaveValue("Mine");
	});

	it("P-15: after saving a name that gets trimmed, the field shows it and the form is clean", async () => {
		await openEditor();
		await userEvent.type(nameField(), " v2  ");
		await userEvent.click(button("Save"));

		await waitFor(() => expect(nameField()).toHaveValue("Mine v2"));
		expect(button("Save")).toBeDisabled();
		expect(button("Cancel")).toBeDisabled();
		expect((await saved()).name).toBe("Mine v2");
	});

	it("P-15: a name with only spaces added saves as it was, and the form is clean", async () => {
		await openEditor();
		const before = await record();
		await userEvent.type(nameField(), "  ");
		await userEvent.click(button("Save"));

		await waitFor(() => expect(nameField()).toHaveValue("Mine"));
		expect(button("Save")).toBeDisabled();
		expect(await record()).toEqual(before);
	});

	it("#213: Save on a protocol deleted meanwhile says so, keeps the draft and doesn't bring it back", async () => {
		await openEditor();
		await userEvent.type(nameField(), " v2");
		const release = await holdWrites(() => deleteProtocol(P));
		await userEvent.click(button("Save"));
		await release();

		expect(await screen.findByText(PROTOCOL_GONE)).toBeVisible();
		expect(nameField()).toHaveValue("Mine v2");
		expect(await record()).toMatchObject({ deleted: true });
	});

	it("#213: once the page has seen the deletion, the draft is still there; without it, the page is not found", async () => {
		await openEditor(undefined, { signedIn: true });
		await userEvent.type(nameField(), " v2");
		expect(button("Publish")).toBeVisible();
		await deleteProtocol(P);
		// Publish goes when the page learns that the protocol is gone
		await waitFor(() => expect(screen.queryByRole("button", { name: "Publish" })).toBeNull());
		expect(nameField()).toHaveValue("Mine v2");

		await userEvent.click(button("Save"));
		expect(await screen.findByText(PROTOCOL_GONE)).toBeVisible();
		expect(nameField()).toHaveValue("Mine v2");
		expect(await record()).toMatchObject({ deleted: true });

		await userEvent.click(button("Cancel"));
		expect(screen.queryByRole("heading", { name: "Edit protocol" })).toBeNull();
		expect(screen.getByRole("heading", { name: /not found/i })).toBeVisible();
	});

	it("#213: a failed write keeps the draft and shows the reason, and Save works again", async () => {
		await openEditor();
		await userEvent.type(nameField(), " v2 ");
		const recover = failWrites();
		await userEvent.click(button("Save"));

		expect(await screen.findByText(/disk full/)).toBeVisible();
		expect(nameField()).toHaveValue("Mine v2 ");
		expect(button("Save")).toBeEnabled();
		expect(button("Save")).toHaveFocus();
		expect((await saved()).name).toBe("Mine");

		recover();
		await userEvent.click(button("Save"));
		await waitFor(async () => expect((await saved()).name).toBe("Mine v2"));
	});

	it("#213: the editor is blocked until the write commits, and saves once", async () => {
		await openEditor();
		await userEvent.type(nameField(), " v2");
		const release = await holdWrites();
		const commits = countProtocolWrites();
		await userEvent.dblClick(button("Save"));

		expect(nameField()).toBeDisabled();
		expect(screen.getByLabelText("Description")).toBeDisabled();
		for (const name of ["Save", "Cancel", "Done", "Add target"])
			expect(button(name)).toBeDisabled();
		expect(rowOf("arms").getByRole("button", { name: "Up" })).toBeDisabled();

		await release();
		await waitFor(() => expect(nameField()).toBeEnabled());
		expect(button("Save")).toBeDisabled(); // clean
		expect(commits).toHaveLength(1);
	});
});

describe("The target list's buttons (P-16, P-18, P-20)", () => {
	it("P-16: a move keeps a rename made meanwhile", async () => {
		await openEditor();
		const release = await holdWrites(() => updateTarget(P, BACK.id, { name: "lats" }));
		await pressOn("arms", "Down");
		await release();
		await waitFor(async () => expect(await names()).toEqual(["lats", "arms"]));
	});

	it("P-18: Duplicate keeps a target added meanwhile", async () => {
		await openEditor();
		const added = target("00000000-0000-4000-8000-0000000000c4", "legs");
		const release = await holdWrites(() => addTargetTo(P, added));
		await pressOn("arms", "Duplicate");
		await release();
		await waitFor(async () =>
			expect(await names()).toEqual(["arms (copy)", "arms", "back", "legs"])
		);
	});

	it("P-20: Show keeps a rename of the protocol made meanwhile", async () => {
		await openEditor([{ ...ARMS, hidden: true }, BACK]);
		await userEvent.click(button(/^Hidden/));
		const release = await holdWrites(() => updateProtocol(P, { name: "Theirs" }));
		await pressOn("arms", "Show arms");
		await release();
		await waitFor(async () => expect(await names()).toEqual(["back", "arms"]));
		expect((await saved()).name).toBe("Theirs");
	});

	it("#213: a button of a target deleted meanwhile writes nothing and says so", async () => {
		await openEditor();
		const release = await holdWrites(() => deleteTargetFrom(P, ARMS.id));
		await pressOn("arms", "Duplicate");
		await release();
		expect(await screen.findByText(TARGET_GONE)).toBeVisible();
		expect(await names()).toEqual(["back"]);
	});
});

describe("The target editor's Save (P-30)", () => {
	it("P-30: saves only the edited field, so a rename and a new metric made meanwhile stay", async () => {
		await openEditor();
		await openTarget();
		await userEvent.type(menuField("description"), "Curls");
		const metrics = [{ id: "p-kg", label: "kg", type: "number", default: 20 }];
		const release = await holdWrites(async () => {
			await updateTarget(P, ARMS.id, { name: "biceps", metrics });
			await updateProtocol(P, { name: "Theirs" });
		});
		await pressInMenu("Save");
		await release();
		await menuClosed();

		expect((await saved()).name).toBe("Theirs");
		expect((await saved()).targets[0]).toEqual({
			...ARMS,
			name: "biceps",
			metrics,
			description: "Curls",
		});
	});

	it("P-28: a space typed after a level's label isn't an edit, so a level added meanwhile stays", async () => {
		await openEditor();
		await openTarget();
		await pressInMenu("Levels");
		const levels = [...ARMS.levels, { id: "l-max", label: "Max", intensity: 5, recovery: 3 }];
		await updateTarget(P, ARMS.id, { levels });
		await userEvent.type(menu().getByDisplayValue("Light"), " ");
		await pressInMenu("Save");
		await menuClosed();
		expect((await saved()).targets[0].levels).toEqual(levels);
	});

	it("P-27: a metric saved with another type gets a new id", async () => {
		await openEditor();
		await openTarget();
		await pressInMenu("Metrics");
		await userEvent.selectOptions(menu().getAllByRole("combobox")[0], "checkbox");
		await pressInMenu("Save");
		await menuClosed();

		const [sets, warm] = (await saved()).targets[0].metrics;
		expect(sets).toMatchObject({ label: "sets", type: "checkbox", default: false });
		expect(sets.id).not.toBe(ARMS.metrics[0].id);
		expect(warm).toEqual(ARMS.metrics[1]);
	});

	it("#213: the icons are blocked until the write commits, too", async () => {
		await openEditor();
		await openTarget();
		await pressInMenu("Icon");
		const back = menu().getByRole("button", { name: "Back" });
		expect(back).toBeEnabled();
		const release = await holdWrites();
		await pressInMenu("Save");
		expect(back).toBeDisabled();
		await userEvent.click(back);
		expect(menu().getByRole("button", { name: "Arms", pressed: true })).toBeInTheDocument();
		await release();
		await menuClosed();
	});

	it.each([
		["target", () => deleteTargetFrom(P, ARMS.id), TARGET_GONE],
		["protocol", () => deleteProtocol(P), PROTOCOL_GONE],
	])(
		"#213: Save after the %s was deleted says so, keeps the draft and doesn't bring it back",
		async (what, remove, message) => {
			await openEditor();
			await openTarget();
			await userEvent.type(menuField("name"), " v2");
			await remove();
			// The page under the editor has followed
			await waitFor(() => expect(screen.queryByText("arms")).toBeNull());
			const before = await record();
			await pressInMenu("Save");

			expect(await screen.findByText(message)).toBeVisible();
			expect(menuField("name")).toHaveValue("arms v2");
			expect(menu().getByRole("button", { name: "Save" })).toBeEnabled();
			expect(await record()).toEqual(before);
			if (what === "protocol") expect(before.deleted).toBe(true);
			else expect(await names()).toEqual(["back"]);
		}
	);

	it("P-25: a name that another target took meanwhile is refused, and the draft stays", async () => {
		await openEditor();
		await openTarget();
		await userEvent.clear(menuField("name"));
		await userEvent.type(menuField("name"), "lats");
		const release = await holdWrites(() => updateTarget(P, BACK.id, { name: "lats" }));
		await pressInMenu("Save");
		await release();

		expect(await screen.findByText("Another target in this protocol has that name.")).toBeVisible();
		expect(menuField("name")).toHaveValue("lats");
		expect(await names()).toEqual(["arms", "lats"]);
	});

	it("P-17, P-19: a new target is refused when the protocol filled up meanwhile, and the draft stays", async () => {
		const filler = Array.from({ length: 29 }, (_, i) =>
			target(`00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`, `t${i}`)
		);
		await openEditor(filler);
		await userEvent.click(button("Add target"));
		await userEvent.click(button("Custom target"));
		await screen.findByRole("heading", { name: "Add Target" });
		await userEvent.type(menuField("name"), "one too many");
		await pressInMenu("Levels");
		await pressInMenu("New level");
		const release = await holdWrites(() => addTargetTo(P, ARMS));
		await pressInMenu("Save");
		await release();

		expect(await screen.findByText("A protocol holds at most 30 targets.")).toBeVisible();
		expect(screen.getByRole("heading", { name: "Add Target" })).toBeVisible();
		expect(await names()).toEqual([...filler.map((t) => t.name), "arms"]);
	});

	it("#213: a failed write keeps the editor and its draft, and Save works again", async () => {
		await openEditor();
		await openTarget();
		await userEvent.type(menuField("name"), " v2");
		const recover = failWrites();
		await pressInMenu("Save");

		expect(await screen.findByText(/disk full/)).toBeVisible();
		expect(menuField("name")).toHaveValue("arms v2");
		expect(menu().getByRole("button", { name: "Save" })).toHaveFocus();
		expect(await names()).toEqual(["arms", "back"]);

		recover();
		await pressInMenu("Save");
		await menuClosed();
		expect(await names()).toEqual(["arms v2", "back"]);
	});

	it("#213: the editor is blocked until the write commits, also for a click outside, and adds once", async () => {
		await openEditor();
		await userEvent.click(button("Add target"));
		await userEvent.click(button("Custom target"));
		await screen.findByRole("heading", { name: "Add Target" });
		await userEvent.type(menuField("name"), "legs");
		await pressInMenu("Levels");
		await pressInMenu("New level");
		await pressInMenu("Description");
		const release = await holdWrites();
		await userEvent.dblClick(menu().getByRole("button", { name: "Save" }));

		expect(menuField("name")).toBeDisabled();
		for (const name of ["Save", "Cancel", "Icon"])
			expect(menu().getByRole("button", { name })).toBeDisabled();
		await userEvent.click(outside());
		expect(menuField("name")).toHaveValue("legs");

		await release();
		await menuClosed();
		expect(await names()).toEqual(["arms", "back", "legs"]);
		expect(screen.queryByRole("button", { name: "Dismiss message" })).toBeNull(); // no alert: a second save would have complained
	});
});

describe("The target's delete dialog (P-21)", () => {
	const openAsk = async () => {
		await openEditor();
		await seedEntry(NOW, ARMS.id, { notes: "an entry" });
		await pressOn("arms", "Delete");
		return within(await screen.findByRole("alertdialog"));
	};

	it.each(["Hide", "Archive", "Delete"])(
		"P-21: %s keeps a rename of the target and of the protocol made meanwhile",
		async (choice) => {
			const ask = await openAsk();
			const release = await holdWrites(async () => {
				await updateTarget(P, BACK.id, { name: "lats" });
				await updateProtocol(P, { name: "Theirs" });
			});
			await userEvent.click(ask.getByRole("button", { name: choice }));
			await release();

			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			expect((await saved()).name).toBe("Theirs");
			expect(await names()).toEqual(choice === "Hide" ? ["arms", "lats"] : ["lats"]);
		}
	);

	it("P-20: a target hidden meanwhile loses Hide in its open dialog", async () => {
		const ask = await openAsk();
		expect(ask.getByRole("button", { name: "Hide" })).toBeVisible();
		await hideTargetIn(P, ARMS.id);
		await waitFor(() =>
			expect(ask.getAllByRole("button").map((b) => b.textContent)).toEqual([
				"Cancel",
				"Archive",
				"Delete",
			])
		);
	});

	it.each(["Hide", "Archive", "Delete"])(
		"#213: when %s can't be written, the dialog stays and nothing has changed",
		async (choice) => {
			const ask = await openAsk();
			const before = await record();
			const recover = failWrites();
			await userEvent.click(ask.getByRole("button", { name: choice }));

			expect(await screen.findByText(/disk full/)).toBeVisible();
			expect(ask.getByRole("button", { name: choice })).toBeEnabled();
			expect(ask.getByRole("button", { name: choice })).toHaveFocus();
			expect(await record()).toEqual(before);
			expect(await stored(NOW, ARMS.id)).toBeTruthy();

			recover();
			await userEvent.click(ask.getByRole("button", { name: choice }));
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		}
	);

	it("#213: the dialog is blocked until the write commits: buttons, Escape and a click outside", async () => {
		const ask = await openAsk();
		const release = await holdWrites();
		await userEvent.dblClick(ask.getByRole("button", { name: "Delete" }));

		for (const name of ["Cancel", "Hide", "Archive", "Delete"])
			expect(ask.getByRole("button", { name })).toBeDisabled();
		await userEvent.keyboard("{Escape}");
		await userEvent.click(outside());
		expect(screen.getByRole("alertdialog")).toBeVisible();

		await release();
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(await names()).toEqual(["back"]);
		expect(await stored(NOW, ARMS.id)).toBeFalsy();
		expect(screen.queryByText(TARGET_GONE)).toBeNull(); // a second Delete would have said so
	});

	it("#213: a second click before the next render does nothing", async () => {
		const ask = await openAsk();
		const remove = ask.getByRole("button", { name: "Delete" });
		// In one act, so React renders only after both
		await act(async () => {
			remove.click();
			remove.click();
		});
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(await names()).toEqual(["back"]);
		expect(screen.queryByText(TARGET_GONE)).toBeNull(); // a second Delete would have said so
	});

	it("#213: Delete on a target removed meanwhile writes nothing, says so and keeps its entries", async () => {
		const ask = await openAsk();
		const release = await holdWrites(() => deleteTargetFrom(P, ARMS.id));
		await userEvent.click(ask.getByRole("button", { name: "Delete" }));
		await release();

		expect(await screen.findByText(TARGET_GONE)).toBeVisible();
		expect(screen.getByRole("alertdialog")).toBeVisible();
		expect(await stored(NOW, ARMS.id)).toBeTruthy();
	});
});

describe("The Hidden section's Edit and Delete (P-20, P-21)", () => {
	const HIDDEN = { ...ARMS, hidden: true };
	const openHidden = async () => {
		await openEditor([HIDDEN, BACK]);
		await seedEntry(NOW, HIDDEN.id, { notes: "an entry" });
		await userEvent.click(button(/^Hidden/));
	};
	const openAsk = async () => {
		await openHidden();
		await pressOn("arms", "Delete arms");
		return within(await screen.findByRole("alertdialog"));
	};

	it("P-20: each hidden target's buttons are named for it", async () => {
		await openEditor([HIDDEN, { ...BACK, hidden: true }]);
		await userEvent.click(button(/^Hidden/));
		for (const name of ["arms", "back"])
			for (const action of ["Show", "Edit", "Delete"])
				expect(button(`${action} ${name}`)).toBeVisible();
		expect(button("Show arms")).toHaveTextContent("Show");
	});

	it("P-20: Edit opens the target's editor, and the saved target stays hidden", async () => {
		await openHidden();
		await pressOn("arms", "Edit arms");
		await screen.findByRole("heading", { name: "Edit Target" });
		expect(menuField("name")).toHaveValue("arms");
		await userEvent.clear(menuField("name"));
		await userEvent.type(menuField("name"), "biceps");
		await pressInMenu("Save");
		await menuClosed();

		expect((await saved()).targets[0]).toEqual({ ...HIDDEN, name: "biceps" });
		// Still listed under Hidden, not among the targets in use
		expect(rowOf("biceps").getByRole("button", { name: "Show biceps" })).toBeVisible();
	});

	it("P-20: Delete offers Cancel, Archive and Delete, and no Hide", async () => {
		const ask = await openAsk();
		expect(ask.getAllByRole("button").map((b) => b.textContent)).toEqual([
			"Cancel",
			"Archive",
			"Delete",
		]);
		expect(await names()).toEqual(["arms", "back"]); // nothing happens before the choice
	});

	it("P-21: Cancel changes nothing", async () => {
		const ask = await openAsk();
		const before = await record();
		await userEvent.click(ask.getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(await record()).toEqual(before);
		expect(await stored(NOW, HIDDEN.id)).toBeTruthy();
		expect(rowOf("arms").getByRole("button", { name: "Show arms" })).toBeVisible();
	});

	it("P-21: Archive removes the target and keeps its entries", async () => {
		const ask = await openAsk();
		await userEvent.click(ask.getByRole("button", { name: "Archive" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(await names()).toEqual(["back"]);
		expect(await stored(NOW, HIDDEN.id)).toBeTruthy();
		expect(screen.queryByText("arms")).toBeNull();
	});

	it("P-21: Delete removes the target and deletes its entries", async () => {
		const ask = await openAsk();
		await userEvent.click(ask.getByRole("button", { name: "Delete" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(await names()).toEqual(["back"]);
		expect(await stored(NOW, HIDDEN.id)).toBeFalsy();
	});

	it.each(["Archive", "Delete"])(
		"#218: when %s can't be written, the dialog stays and nothing has changed",
		async (choice) => {
			const ask = await openAsk();
			const before = await record();
			const recover = failWrites();
			await userEvent.click(ask.getByRole("button", { name: choice }));

			expect(await screen.findByText(/disk full/)).toBeVisible();
			expect(ask.getByRole("button", { name: choice })).toBeEnabled();
			expect(await record()).toEqual(before);
			expect(await stored(NOW, HIDDEN.id)).toBeTruthy();

			recover();
			await userEvent.click(ask.getByRole("button", { name: choice }));
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			expect(await names()).toEqual(["back"]);
		}
	);
});
