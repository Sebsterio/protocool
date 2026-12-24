import { expect } from "@playwright/test";

import { App } from "./app.js";

// The Statistics page: the streak, the plans completed and the charts of one target.
export class StatisticsPage {
	constructor(page) {
		this.page = page;
		this.menu = page.getByRole("combobox", { name: "Target" });
	}

	async open() {
		await new App(this.page).goTo("Statistics");
		await expect(this.page.getByRole("heading", { name: "Statistics" })).toBeVisible();
	}

	section(name) {
		return this.page.getByRole("region", { name });
	}

	async expectStreak(days) {
		await expect(this.section("Streak")).toContainText(`${days}${days === 1 ? "day" : "days"}`);
	}

	/** The names in the menu's Archived group, as they are shown. */
	archived() {
		return this.menu.locator('optgroup[label="Archived"] option');
	}

	async pickTarget(name) {
		await this.menu.selectOption({ label: name });
	}

	/** The volume charted for this week, the last bar of the weekly chart. */
	async expectVolumeThisWeek(volume) {
		await this.page.getByRole("button", { name: "Weekly" }).click();
		await expect(this.mark(`this week so far: ${volume}`)).toBeVisible();
	}

	/** The mark of a chart, by its day or week and its value. */
	mark(name) {
		return this.page.getByRole("button", { name, exact: true });
	}
}
