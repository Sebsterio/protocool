import { expect } from "@playwright/test";

import { App } from "./app.js";

export class SettingsPage {
	constructor(page) {
		this.page = page;
		this.cellSize = page.getByRole("slider", { name: "Cell size" });
	}

	async open() {
		await new App(this.page).goTo("Settings");
		await expect(this.page.getByRole("heading", { name: "Settings" })).toBeVisible();
	}

	radio(name) {
		return this.page.getByRole("radio", { name, exact: true });
	}
}
