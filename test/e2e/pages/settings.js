import { expect } from "@playwright/test";

import { App } from "./app.js";
import { expectColumns } from "./layout.js";

export class SettingsPage {
	constructor(page) {
		this.page = page;
		this.trackerScale = page.getByRole("slider", { name: "Tracker scale" });
		this.cellHeight = page.getByRole("slider", { name: "Cell height" });
	}

	async open() {
		await new App(this.page).goTo("Settings");
		await expect(this.page.getByRole("heading", { name: "Settings" })).toBeVisible();
	}

	async expectColumns(count) {
		await expectColumns(this.page.locator(".settings"), count);
	}

	async setCellHeight(lines) {
		await this.cellHeight.fill(String(lines));
	}

	radio(name) {
		return this.page.getByRole("radio", { name, exact: true });
	}
}
