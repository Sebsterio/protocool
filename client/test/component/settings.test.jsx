import { startAppearance } from "@/data/appearance";
import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { getPath, renderApp } from "./render.jsx";
import { startGuest } from "./seed.js";

beforeEach(async () => {
	vi.stubGlobal("matchMedia", () => new EventTarget());
	startAppearance();
	await startGuest();
});

it("A-15: redirects /options to Settings", async () => {
	await renderApp("/options");
	expect(await screen.findByRole("heading", { name: "Settings" })).toBeVisible();
	expect(getPath()).toBe("/settings");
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
		cellSize: 90,
		targetsExpanded: false,
	});
	await userEvent.click(mode.getByRole("radio", { name: "Dark" }));
	expect(globalThis.document.documentElement.dataset.mode).toBe("dark");
	expect(JSON.parse(localStorage.getItem("appearance"))).toEqual({
		theme: "mint",
		colorMode: "dark",
		cellSize: 90,
		targetsExpanded: false,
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

it("A-12, A-13: Cell size shows its range and applies and saves changes immediately", async () => {
	await renderApp("/settings");
	const slider = await screen.findByRole("slider", { name: "Cell size" });
	expect(slider).toHaveAttribute("min", "60");
	expect(slider).toHaveAttribute("max", "120");
	expect(slider).toHaveAttribute("step", "10");
	expect(slider).toHaveValue("90");
	expect(slider).toHaveAttribute("aria-valuetext", "90 px");
	expect(screen.getByText("90 px")).toBeVisible();
	fireEvent.input(slider, { target: { value: "110" } });
	expect(slider).toHaveAttribute("aria-valuetext", "110 px");
	expect(screen.getByText("110 px")).toBeVisible();
	expect(globalThis.document.documentElement.style.getPropertyValue("--cell-size")).toBe("110px");
	expect(JSON.parse(localStorage.getItem("appearance")).cellSize).toBe(110);
});
