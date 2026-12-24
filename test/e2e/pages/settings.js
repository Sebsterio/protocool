import { expect } from "@playwright/test";

import { App } from "./app.js";
import { expectColumns } from "./layout.js";

export class SettingsPage {
	constructor(page) {
		this.page = page;
		this.trackerScale = page.getByRole("slider", { name: "Tracker scale" });
	}

	async open() {
		await new App(this.page).goTo("Settings");
		await expect(this.page.getByRole("heading", { name: "Settings" })).toBeVisible();
	}

	async expectColumns(count) {
		await expectColumns(this.page.locator(".settings"), count);
	}

	// The cell height's options are named by their lines (A-20)
	async setCellHeight(lines) {
		await this.radio(lines === 1 ? "1 line" : `${lines} lines`).check();
	}

	radio(name) {
		return this.page.getByRole("radio", { name, exact: true });
	}
}
