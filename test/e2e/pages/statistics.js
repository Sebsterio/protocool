import { expect } from "@playwright/test";

import { AccountPage } from "./account.js";
import { App } from "./app.js";
import { EntryModal } from "./entry-modal.js";
import { TrackerDays } from "./tracker-days.js";
import { TrackerPage } from "./tracker.js";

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

	/** Opens the page for a guest who logged "Shoulders", with the same values, on every day of the charts. */
	async openTrainedDaily() {
		const account = new AccountPage(this.page);
		const tracker = new TrackerPage(this.page);
		await account.goto();
		await account.continueAsGuest();
		await tracker.expectVisible();
		await new TrackerDays(this.page).open("Shoulders", 0);
		const modal = new EntryModal(this.page);
		await modal.addLog();
		await modal.tapLevel("Medium");
		await modal.expectClosed();
		await this.repeatTodayDaily();
		await this.open();
		await this.pickTarget("Shoulders");
	}

	/** Copies today's entries to every one of the 55 days before, in the database, and opens the page again. */
	async repeatTodayDaily() {
		await this.page.evaluate(async () => {
			const result = (request) =>
				new Promise((resolve, reject) => {
					request.onsuccess = () => resolve(request.result);
					request.onerror = () => reject(request.error);
				});
			const db = await result(globalThis.indexedDB.open("protocool"));
			const store = db.transaction("entries", "readwrite").objectStore("entries");
			for (const entry of await result(store.getAll())) {
				const day = new Date(`${entry.date}T12:00:00Z`);
				for (let i = 1; i < 56; i++) {
					day.setUTCDate(day.getUTCDate() - 1);
					const date = day.toISOString().slice(0, 10);
					const id = `${date}:${entry.targetId}`;
					await result(store.put({ ...entry, id, date, data: { ...entry.data, date } }));
				}
			}
			db.close();
		});
		await this.page.reload();
	}

	/** Points at every mark of a chart in turn, and returns those that the chart didn't pick. */
	async marksNotPicked(chart) {
		const plot = this.page.getByRole("toolbar", { name: chart });
		await plot.scrollIntoViewIfNeeded();
		const missed = [];
		for (const mark of await plot.getByRole("button").all()) {
			const { x, y, width, height } = await mark.boundingBox();
			await this.page.mouse.move(x + width / 2, y + height / 2);
			const when = (await mark.getAttribute("aria-label")).split(":")[0];
			const readout = this.page
				.locator(".statistics__chart")
				.filter({ has: plot })
				.locator("p")
				.first();
			if (!(await readout.textContent()).endsWith(when)) missed.push(when);
		}
		return missed;
	}
}
