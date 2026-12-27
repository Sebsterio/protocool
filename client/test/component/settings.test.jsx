import { startAppearance } from "@/data/appearance";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import Header from "@/components/header";
import { routes } from "@/routes";

import { getPath, renderApp } from "./render.jsx";
import { startGuest } from "./seed.js";

const PRESS_DEFAULTS = {
	secondPress: "deselect",
	longPress: "edit",
	longPressSelected: "edit",
};

beforeEach(async () => {
	vi.stubGlobal("matchMedia", () => new EventTarget());
	startAppearance();
	await startGuest();
});

it("A-40: Settings is immediately before Account in the navigation", () => {
	expect(routes.map(({ name }) => name)).toEqual([
		"Tracker",
		"Protocols",
		"Statistics",
		"Settings",
		"Account",
	]);
});

it("A-15: redirects /options to Settings", async () => {
	await renderApp("/options");
	expect(await screen.findByRole("heading", { name: "Settings" })).toBeVisible();
	expect(getPath()).toBe("/settings");
});

it("A-15: has the sections Appearance, Tracker presses and Messages", async () => {
	await renderApp("/settings");
	const appearance = within(await screen.findByRole("region", { name: "Appearance" }));
	expect(
		appearance
			.getAllByText(/./, { selector: "legend, .settings-size label" })
			.map((label) => label.textContent)
	).toEqual([
		"Target icons",
		"Icon style",
		"Tracker scale",
		"Cell height",
		"Theme",
		"Mode",
		"Tracker skin",
	]);
	const presses = within(screen.getByRole("region", { name: "Tracker presses" }));
	expect(presses.getAllByRole("combobox")).toHaveLength(3);
	const messages = within(screen.getByRole("region", { name: "Messages" }));
	expect(messages.getAllByRole("checkbox")).toHaveLength(1);
	expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
});

it("A-13: Theme and Mode show the current choices and apply and save each change", async () => {
	await renderApp("/settings");
	const theme = within(await screen.findByRole("group", { name: "Theme" }));
	const mode = within(screen.getByRole("group", { name: "Mode" }));
	expect(theme.getByRole("radio", { name: "Sky" })).toBeChecked();
	expect(mode.getByRole("radio", { name: "System" })).toBeChecked();

	await userEvent.click(theme.getByRole("radio", { name: "Mint" }));
	expect(globalThis.document.documentElement.dataset.theme).toBe("mint");
	expect(JSON.parse(localStorage.getItem("appearance"))).toEqual({
		theme: "mint",
		colorMode: "system",
		trackerSkin: "vivid",
		iconStyle: "silhouette",
		targetIcons: "male",
		trackerScale: 100,
		cellHeight: 1,
		targetsExpanded: true,
		savedToast: true,
		...PRESS_DEFAULTS,
	});
	await userEvent.click(mode.getByRole("radio", { name: "Dark" }));
	expect(globalThis.document.documentElement.dataset.mode).toBe("dark");
	expect(JSON.parse(localStorage.getItem("appearance"))).toEqual({
		theme: "mint",
		colorMode: "dark",
		trackerSkin: "vivid",
		iconStyle: "silhouette",
		targetIcons: "male",
		trackerScale: 100,
		cellHeight: 1,
		targetsExpanded: true,
		savedToast: true,
		...PRESS_DEFAULTS,
	});
	expect(theme.getByRole("radio", { name: "Mint" })).toBeChecked();
	expect(mode.getByRole("radio", { name: "Dark" })).toBeChecked();
});

it("A-13: the checked choices follow a change in another tab", async () => {
	await renderApp("/settings");
	await screen.findByRole("group", { name: "Theme" });
	localStorage.setItem("appearance", '{"theme":"ember","colorMode":"light"}');
	act(() => {
		globalThis.dispatchEvent(new globalThis.StorageEvent("storage", { key: "appearance" }));
	});
	expect(screen.getByRole("radio", { name: "Ember" })).toBeChecked();
	expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();
});

it("A-19, A-13: Tracker scale shows its range and applies and saves changes immediately", async () => {
	await renderApp("/settings");
	const slider = await screen.findByRole("slider", { name: "Tracker scale" });
	expect(slider).toHaveAttribute("min", "70");
	expect(slider).toHaveAttribute("max", "150");
	expect(slider).toHaveAttribute("step", "10");
	expect(slider).toHaveValue("100");
	expect(slider).toHaveAttribute("aria-valuetext", "100%");
	expect(screen.getByText("100%")).toBeVisible();
	fireEvent.input(slider, { target: { value: "120" } });
	expect(slider).toHaveAttribute("aria-valuetext", "120%");
	expect(screen.getByText("120%")).toBeVisible();
	expect(JSON.parse(localStorage.getItem("appearance")).trackerScale).toBe(120);
	expect(screen.queryByRole("slider", { name: "Cell size" })).toBeNull();
});

it("A-24, A-13: Tracker skin is Vivid or Classic, Vivid by default, and applies at once", async () => {
	await renderApp("/settings");
	const skin = within(await screen.findByRole("group", { name: "Tracker skin" }));
	expect(skin.getAllByRole("radio")).toHaveLength(2);
	expect(skin.getByRole("radio", { name: "Vivid" })).toBeChecked();
	expect(globalThis.document.documentElement.dataset.trackerSkin).toBe("vivid");
	await userEvent.click(skin.getByRole("radio", { name: "Classic" }));
	expect(skin.getByRole("radio", { name: "Classic" })).toBeChecked();
	expect(globalThis.document.documentElement.dataset.trackerSkin).toBe("classic");
	expect(JSON.parse(localStorage.getItem("appearance")).trackerSkin).toBe("classic");
});

it("A-26, A-13: Target icons is Male or Female, Male by default, and is saved immediately", async () => {
	await renderApp("/settings");
	const icons = within(await screen.findByRole("group", { name: "Target icons" }));
	expect(icons.getAllByRole("radio")).toHaveLength(2);
	expect(icons.getByRole("radio", { name: "Male" })).toBeChecked();
	await userEvent.click(icons.getByRole("radio", { name: "Female" }));
	expect(icons.getByRole("radio", { name: "Female" })).toBeChecked();
	expect(JSON.parse(localStorage.getItem("appearance")).targetIcons).toBe("female");
});

it("A-32, A-13: Icon style saves the choice immediately and only Minimal is disabled", async () => {
	await renderApp("/settings");
	const style = within(await screen.findByRole("group", { name: "Icon style" }));
	expect(style.getAllByRole("radio")).toEqual(
		["Contour", "Silhouette", "Anatomic", "Minimal (coming soon)"].map((name) =>
			style.getByRole("radio", { name, exact: true })
		)
	);
	expect(style.getByRole("radio", { name: "Silhouette" })).toBeChecked();
	const coming = style.getByRole("radio", { name: "Minimal (coming soon)" });
	expect(coming).toBeDisabled();
	await userEvent.click(coming);
	expect(coming).not.toBeChecked();
	for (const name of ["Contour", "Anatomic"]) {
		const option = style.getByRole("radio", { name });
		await userEvent.click(option);
		expect(option).toBeChecked();
		expect(JSON.parse(localStorage.getItem("appearance")).iconStyle).toBe(name.toLowerCase());
	}
});

it("A-20, A-13: Cell height is 1, 2 or 3 lines, 1 by default, and is saved immediately", async () => {
	await renderApp("/settings");
	const height = await screen.findByRole("slider", { name: "Cell height" });
	expect(height).toHaveAttribute("min", "1");
	expect(height).toHaveAttribute("max", "3");
	expect(height).toHaveAttribute("step", "1");
	expect(height).toHaveValue("1");
	expect(height).toHaveAttribute("aria-valuetext", "1 line");
	expect(screen.getByText("1 line")).toBeVisible();
	for (const lines of [2, 3, 1]) {
		fireEvent.input(height, { target: { value: String(lines) } });
		const text = lines === 1 ? "1 line" : `${lines} lines`;
		expect(height).toHaveAttribute("aria-valuetext", text);
		expect(screen.getByText(text)).toBeVisible();
		expect(JSON.parse(localStorage.getItem("appearance")).cellHeight).toBe(lines);
	}
});

it("A-21, T-19: what three presses do can be chosen, each from its own list, and is saved at once", async () => {
	await renderApp("/settings");
	const presses = within(await screen.findByRole("region", { name: "Tracker presses" }));
	const names = (select) =>
		within(select)
			.getAllByRole("option")
			.map((o) => o.textContent);
	const FUNCTIONS = [
		"Cycle level",
		"Done all",
		"Done next",
		"Duplicate",
		"Move",
		"Note",
		"Edit",
		"Nothing",
	];
	for (const [label, initial, options, key, choice, saved] of [
		[
			"Press on the selected cell",
			"Deselect",
			["Deselect", ...FUNCTIONS],
			"secondPress",
			"Edit",
			"edit",
		],
		["Long press on another cell", "Edit", FUNCTIONS, "longPress", "Cycle level", "cycleLevel"],
		[
			"Long press on the selected cell",
			"Edit",
			FUNCTIONS,
			"longPressSelected",
			"Nothing",
			"nothing",
		],
	]) {
		const select = presses.getByRole("combobox", { name: label });
		expect(select).toHaveDisplayValue(initial);
		expect(names(select)).toEqual(options);
		await userEvent.selectOptions(select, choice);
		expect(JSON.parse(localStorage.getItem("appearance"))[key]).toBe(saved);
		expect(select).toHaveDisplayValue(choice);
	}
});

it("A-36, A-13: the Saved toast can be turned off and on, and is on by default", async () => {
	await renderApp("/settings");
	const box = await screen.findByRole("checkbox", { name: "Show “Saved” with Undo" });
	expect(box).toBeChecked();
	await userEvent.click(box);
	expect(box).not.toBeChecked();
	expect(JSON.parse(localStorage.getItem("appearance")).savedToast).toBe(false);
	await userEvent.click(box);
	expect(box).toBeChecked();
	expect(JSON.parse(localStorage.getItem("appearance")).savedToast).toBe(true);
});

it("A-35: Reset asks first, and then puts every setting back and stores none", async () => {
	const user = userEvent.setup();
	await renderApp("/settings");
	await user.click(await screen.findByRole("radio", { name: "Mint" }));
	await user.selectOptions(
		screen.getByRole("combobox", { name: "Long press on another cell" }),
		"Nothing"
	);
	const reset = screen.getByRole("button", { name: "Reset settings to default" });

	await user.click(reset);
	const question = within(screen.getByRole("alertdialog", { name: "Reset settings to default?" }));
	await user.click(question.getByRole("button", { name: "Cancel" }));
	expect(screen.queryByRole("alertdialog")).toBeNull();
	expect(screen.getByRole("radio", { name: "Mint" })).toBeChecked();

	await user.click(reset);
	await user.click(screen.getByRole("button", { name: "Reset" }));
	expect(screen.queryByRole("alertdialog")).toBeNull();
	expect(screen.getByRole("radio", { name: "Sky" })).toBeChecked();
	expect(globalThis.document.documentElement.dataset.theme).toBe("sky");
	expect(screen.getByRole("combobox", { name: "Long press on another cell" })).toHaveDisplayValue(
		"Edit"
	);
	expect(localStorage.getItem("appearance")).toBeNull();
	expect(reset).toHaveFocus();
});

it("A-31: shows the version in Settings", async () => {
	await renderApp("/settings");
	expect(await screen.findByText("Version dev")).toBeVisible();
});

it("A-31: shows the version beneath the logo", () => {
	render(<Header routes={[]} />);
	expect(within(screen.getByText("Protocool")).getByText("dev")).toBeVisible();
});
