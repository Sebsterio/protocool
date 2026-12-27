// The "Edit Target" modal (opened from the tracker or the protocol editor; container: containers/protocol-target-menu).
import { useCommit } from "@/contexts/alert";
import { saveAppearance } from "@/data/appearance.ts";
import { libraryIconKeys } from "@/data/target-library";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";

import { getIconSet, loadIconSet } from "@/containers/icon-set";
import ProtocolTargetMenu from "@/containers/protocol-target-menu";

import { renderAt } from "./render.jsx";
import { savedProtocol, startGuest, target, withProtocol } from "./seed.js";

const arms = target("standard-arms", "arms", { description: "Curls and dips" });
const back = target("standard-back", "back");

const renderMenu = async (menuTarget = arms) => {
	await startGuest();
	await withProtocol("p1", {
		name: "My protocol",
		targets: [menuTarget, back],
	});
	const closeModal = () => {};
	const Menu = () => (
		<ProtocolTargetMenu
			protocolId="p1"
			targetId={menuTarget.id}
			closeModal={closeModal}
			setMenuClose={closeModal}
			{...useCommit()}
		/>
	);
	await renderAt(Menu, { url: "/protocols/p1/edit" });
	await screen.findByRole("heading", { name: "Edit Target" });
};

describe("Edit Target modal", () => {
	beforeEach(() => loadIconSet({ iconStyle: "silhouette", targetIcons: "male" }));

	it("#221: the keyboard selects named icons with Enter and Space", async () => {
		onTestFinished(() => act(() => saveAppearance({ iconStyle: "silhouette" })));
		act(() => saveAppearance({ iconStyle: "contour" }));
		await renderMenu();
		const user = userEvent.setup();
		await user.click(screen.getByRole("button", { name: "Icon" }));
		const icons = screen.getByRole("group", { name: "Icon" });
		const fullBody = screen.getByRole("button", { name: "Full body" });
		const upperBody = screen.getByRole("button", { name: "Upper body" });
		const arms = screen.getByRole("button", { name: "Arms", pressed: true });
		expect(icons).toContainElement(fullBody);
		await user.tab();
		await user.tab();
		await user.tab();
		expect(fullBody).toHaveFocus();
		await user.keyboard("{Enter}");
		expect(fullBody).toHaveAttribute("aria-pressed", "true");
		expect(arms).toHaveAttribute("aria-pressed", "false");
		await user.tab();
		expect(upperBody).toHaveFocus();
		await user.keyboard(" ");
		expect(upperBody).toHaveAttribute("aria-pressed", "true");
	});

	it("#374: a screen reader hears which tab is open", async () => {
		await renderMenu();
		const pressed = () =>
			screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);
		expect(pressed()).toEqual(["Description"]);
		await userEvent.click(screen.getByRole("button", { name: "Levels" }));
		expect(pressed()).toEqual(["Levels"]);
	});

	it("P-26, A-26: the Icon tab shows the set that Settings chose", async () => {
		onTestFinished(() => act(() => saveAppearance({ targetIcons: "male" })));
		await loadIconSet({ iconStyle: "silhouette", targetIcons: "female" });
		const chest = (targetIcons) =>
			getIconSet({ iconStyle: "silhouette", targetIcons }).get("chest").url;
		await renderMenu();
		await userEvent.click(screen.getByRole("button", { name: "Icon" }));
		const image = screen.getByRole("img", { name: "Chest" });
		expect(image).toHaveAttribute("src", chest("male"));
		act(() => saveAppearance({ targetIcons: "female" }));
		expect(image).toHaveAttribute("src", chest("female"));
	});

	it("P-26, P-39: the icons are in the library's categories; an icon that it doesn't have comes first", async () => {
		await renderMenu(target("standard-odd", "odd", { icon: "no-such-icon" }));
		await userEvent.click(screen.getByRole("button", { name: "Icon" }));
		const icons = within(screen.getByRole("group", { name: "Icon" }));
		expect(icons.getAllByRole("heading").map((h) => h.textContent)).toEqual([
			"Body",
			"Strength",
			"Cardio",
			"Sports",
			"Mobility and care",
			"Rest and recovery",
		]);
		expect(icons.getAllByRole("button")[0]).toHaveAccessibleName("no-such-icon");
		const sports = within(icons.getByRole("group", { name: "Sports" }));
		expect(sports.getByRole("button", { name: "Tennis" })).toBeVisible();
	});

	it("P-26, A-32: Contour offers the full library and selects an existing non-starter icon", async () => {
		onTestFinished(() => act(() => saveAppearance({ iconStyle: "silhouette" })));
		act(() => saveAppearance({ iconStyle: "contour" }));
		await renderMenu(target("standard-squat", "squat", { icon: "squat" }));
		await userEvent.click(screen.getByRole("button", { name: "Icon" }));
		const icons = within(screen.getByRole("group", { name: "Icon" }));
		expect(icons.getAllByRole("button")).toHaveLength(libraryIconKeys().length);
		expect(icons.getByRole("button", { pressed: true })).toHaveAccessibleName("Squat");
		await waitFor(() =>
			expect(getIconSet({ iconStyle: "contour", targetIcons: "male" }).isPartial).toBeFalsy()
		);
		expect(icons.getByRole("img", { name: "Squat" })).toHaveAttribute(
			"src",
			getIconSet({ iconStyle: "contour", targetIcons: "male" }).get("squat").url
		);
		// It can be picked again after another one
		await userEvent.click(icons.getByRole("button", { name: "Arms" }));
		await userEvent.click(icons.getByRole("button", { name: "Squat", pressed: false }));
		expect(icons.getByRole("button", { pressed: true })).toHaveAccessibleName("Squat");
	});

	it("#221: names each level and metric control by row", async () => {
		await renderMenu();
		await userEvent.click(screen.getByRole("button", { name: "Levels" }));
		for (const [role, name] of [
			["textbox", "Level 1 label"],
			["spinbutton", "Level 1 intensity"],
			["spinbutton", "Level 1 recovery"],
			["button", "Remove level 1"],
		])
			expect(screen.getByRole(role, { name })).toBeVisible();
		await userEvent.click(screen.getByRole("button", { name: "Metrics" }));
		for (const [role, name] of [
			["textbox", "Metric 1 label"],
			["combobox", "Metric 1 type"],
			["spinbutton", "Metric 1 default"],
			["checkbox", "Metric 2 default"],
			["button", "Remove metric 1"],
		])
			expect(screen.getByRole(role, { name })).toBeVisible();
	});

	it("A-34: Enter goes from field to field, and after the last one to Save", async () => {
		await renderMenu();
		await userEvent.click(screen.getByRole("textbox", { name: "name" }));
		// The Enter that accepts an input method's text, as Safari sends it
		fireEvent.keyDown(screen.getByRole("textbox", { name: "name" }), {
			key: "Enter",
			keyCode: 229,
		});
		expect(screen.getByRole("textbox", { name: "name" })).toHaveFocus();
		await userEvent.keyboard("{Enter}");
		expect(screen.getByRole("textbox", { name: "description" })).toHaveFocus();
		await userEvent.click(screen.getByRole("button", { name: "Levels" }));
		const boxes = screen.getAllByRole("spinbutton", { name: /recovery$/ });
		await userEvent.click(boxes.at(-1));
		await userEvent.keyboard("{Enter}");
		expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
	});

	it("P-24: shows the tabs and the target's labelled name and description", async () => {
		await renderMenu();
		for (const tab of ["Description", "Icon", "Metrics", "Levels"]) {
			expect(screen.getByRole("button", { name: tab })).toBeVisible();
		}
		expect(screen.getByLabelText("name")).toHaveValue("arms");
		expect(screen.getByLabelText("description")).toHaveValue("Curls and dips");
	});

	it("P-30: saves a renamed target into the protocol, keeping the target's id", async () => {
		await renderMenu();
		const name = screen.getByLabelText("name");
		await userEvent.clear(name);
		await userEvent.type(name, "biceps");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(async () =>
			expect((await savedProtocol("p1")).data.targets.map((f) => [f.id, f.name])).toEqual([
				["standard-arms", "biceps"],
				["standard-back", "back"],
			])
		);
	});

	it("P-22: saving an edited target keeps its hidden flag", async () => {
		await renderMenu({ ...arms, hidden: true });
		const name = screen.getByLabelText("name");
		await userEvent.clear(name);
		await userEvent.type(name, "biceps");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(async () =>
			expect((await savedProtocol("p1")).data.targets[0]).toMatchObject({
				id: "standard-arms",
				name: "biceps",
				hidden: true,
			})
		);
	});

	it("P-25: lets a target keep its own name while editing it (names are unique among the other targets)", async () => {
		await renderMenu();
		const name = screen.getByLabelText("name");
		await userEvent.clear(name);
		await userEvent.type(name, "arms");
		expect(name).toHaveValue("arms");
	});

	it("P-27: adds a metric with a stable id, typed as a number with default 1, and keeps it when saved", async () => {
		await renderMenu();
		await userEvent.click(screen.getByRole("button", { name: "Metrics" }));
		await userEvent.click(screen.getByRole("button", { name: "New metric" }));
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(async () => {
			const saved = (await savedProtocol("p1")).data.targets[0];
			expect(saved.metrics.map((p) => p.label)).toEqual(["sets", "warm", "new"]);
			expect(saved.metrics[2]).toMatchObject({ type: "number", default: 1 });
			expect(saved.metrics[2].id).toMatch(/^[A-Za-z0-9_-]{1,36}$/);
		});
	});
});

describe("Edit Target modal: the spec's metric rules (#163)", () => {
	const savedTarget = async () => (await savedProtocol("p1")).data.targets[0];

	it("P-27: a number becomes a large number, with its id, and takes a default up to 99,999", async () => {
		await renderMenu();
		await userEvent.click(screen.getByRole("button", { name: "Metrics" }));
		const type = screen.getByLabelText("Metric 1 type");
		expect([...type.options].map((o) => o.text)).toEqual(["Number", "Large number", "Checkbox"]);
		await userEvent.selectOptions(type, "Large number");
		const value = screen.getByLabelText("Metric 1 default");
		expect(value).toHaveValue("3");
		await userEvent.clear(value);
		await userEvent.type(value, "123456");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(async () =>
			expect((await savedTarget()).metrics[0]).toEqual({
				id: "p-sets",
				label: "sets",
				type: "large-number",
				default: 99_999,
			})
		);
	});

	it("P-29: Save refuses a target with neither a level nor a metric", async () => {
		const oneMetric = target("standard-arms", "arms", {
			levels: [],
			metrics: [{ id: "p-sets", label: "sets", type: "number", default: 3 }],
		});
		await renderMenu(oneMetric);
		await userEvent.click(screen.getByRole("button", { name: "Metrics" }));
		await userEvent.click(screen.getByRole("button", { name: "Remove metric 1" }));
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		expect(
			await screen.findByText("A target needs at least one level or one metric.")
		).toBeVisible();
		expect((await savedTarget()).metrics).toHaveLength(1);
	});

	it("P-27: a number default is a whole number from 0 to 999", async () => {
		await renderMenu();
		await userEvent.click(screen.getByRole("button", { name: "Metrics" }));
		const [setsDefault] = screen.getAllByRole("spinbutton");
		await userEvent.clear(setsDefault);
		await userEvent.type(setsDefault, "1500");
		expect(setsDefault).toHaveValue("999");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(async () => expect((await savedTarget()).metrics[0].default).toBe(999));
	});

	it("P-27: a decimal typed as a number default is rounded once, not at each key", async () => {
		await renderMenu();
		await userEvent.click(screen.getByRole("button", { name: "Metrics" }));
		const [setsDefault] = screen.getAllByRole("spinbutton");
		await userEvent.clear(setsDefault);
		expect(setsDefault).toHaveValue("");
		await userEvent.type(setsDefault, "12.25");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(async () => expect((await savedTarget()).metrics[0].default).toBe(12));
	});

	it("P-25: a name can grow through another target's name; Save refuses a repeat", async () => {
		await renderMenu();
		const name = screen.getByLabelText("name");
		await userEvent.clear(name);
		await userEvent.type(name, "back 2"); // passes through "back", the other target's name
		expect(name).toHaveValue("back 2");

		await userEvent.clear(name);
		await userEvent.type(name, "back "); // the records trim it: a repeat
		await userEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(await screen.findByText("Another target in this protocol has that name.")).toBeVisible();
		expect((await savedTarget()).name).toBe("arms");
	});

	it("P-27: the label 'done' isn't reserved", async () => {
		await renderMenu();
		await userEvent.click(screen.getByRole("button", { name: "Metrics" }));
		const label = screen.getByDisplayValue("sets");
		await userEvent.clear(label);
		await userEvent.type(label, "done");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(async () => expect((await savedTarget()).metrics[0].label).toBe("done"));
	});
});
