import { expect } from "@playwright/test";

import { expectColumns } from "./layout.js";

export class ProtocolsPage {
	constructor(page) {
		this.page = page;
		this.heading = page.getByRole("heading", { name: "Protocols", exact: true });
		this.privateTab = page.getByRole("button", { name: "Private", exact: true });
		this.publicTab = page.getByRole("button", { name: "Public", exact: true });
		this.spinner = page.locator(".spinner__content");
	}

	async expectOpen() {
		await expect(this.heading).toBeVisible();
	}

	async openPrivate() {
		await this.privateTab.click();
		await expect(this.privateTab).toHaveAttribute("aria-pressed", "true");
	}

	async openPublic() {
		await this.publicTab.click();
		await expect(this.publicTab).toHaveAttribute("aria-pressed", "true");
	}

	// A list row: the card holding the protocol name text (and its buttons)
	row(name) {
		return this.page.locator(".card").filter({ has: this.page.getByText(name, { exact: true }) });
	}

	/** How many cards are beside each other in the list. */
	async expectColumns(count) {
		await expectColumns(this.page.locator(".cards"), count);
	}

	async expectNoRows() {
		await expect(this.page.locator(".card")).toHaveCount(0);
	}

	async expectListed(name, times = 1) {
		await expect(this.row(name)).toHaveCount(times);
	}

	async resetStarter(name) {
		await this.row(name).getByRole("button", { name: "Reset" }).click();
		const dialog = this.page.getByRole("alertdialog", { name: `Reset ${name}?` });
		await dialog.getByRole("button", { name: "Reset protocol" }).click();
		await expect(dialog).toHaveCount(0);
	}

	descriptionToggle(name) {
		return this.row(name).getByRole("button", { name: /^Show (more|less)/ });
	}

	async expectWrappedItem(name) {
		const item = this.row(name).locator("ol li").first();
		await expect(item).toBeVisible();
		const layout = await item.evaluate((li) => {
			const [marker, text] = li.children;
			return {
				left: marker.getBoundingClientRect().left === li.getBoundingClientRect().left,
				wrapped: text.clientHeight > parseFloat(globalThis.getComputedStyle(text).lineHeight),
				fits: li.scrollWidth <= li.clientWidth,
				markerFits: marker.scrollWidth <= marker.clientWidth,
			};
		});
		expect(layout).toEqual({ left: true, wrapped: true, fits: true, markerFits: true });
	}

	async duplicate(name) {
		await this.row(name).getByRole("button", { name: "Duplicate" }).click();
	}

	async edit(name) {
		await this.row(name).getByRole("button", { name: "Edit" }).click();
	}

	async editByKeyboard(name) {
		await this.row(name).getByRole("button", { name: "Edit" }).press("Enter");
	}

	// Opens the confirmation and checks that its buttons can be clicked; `trial` doesn't press them
	async expectDeleteChoicesReachable(name) {
		await this.row(name).getByRole("button", { name: "Delete" }).click();
		const buttons = this.page.getByRole("alertdialog").getByRole("button");
		await expect(buttons).toHaveCount(3);
		for (const button of await buttons.all()) await button.click({ trial: true, timeout: 5000 });
	}

	/** Deletes a protocol and archives its targets (P-6). */
	async deleteKeepingData(name) {
		await this.row(name).getByRole("button", { name: "Delete" }).click();
		await this.page
			.getByRole("alertdialog")
			.getByRole("button", { name: "Delete protocol, keep data" })
			.click();
		await expect(this.row(name)).toHaveCount(0);
	}

	async activate(name) {
		await this.row(name).getByRole("button", { name: "Activate" }).click();
	}

	/** By keyboard. The button is disabled afterwards. */
	async activateByKeyboard(name) {
		await this.row(name).getByRole("button", { name: "Activate" }).press("Enter");
	}

	async expectActivated(name) {
		await expect(this.row(name).getByRole("button", { name: "Active" })).toBeDisabled();
	}

	/** Opens or closes the Public list's section for what the user has published (P-36). */
	async toggleOwn() {
		await this.page.getByRole("button", { name: /^Published by you \(\d of 5\)$/ }).click();
	}

	async unpublish(name) {
		await this.toggleOwn();
		await this.page
			.getByRole("group", { name: `${name}, published by you` })
			.getByRole("button", { name: "Unpublish" })
			.click();
		const dialog = this.page.getByRole("alertdialog", { name: `Unpublish ${name}?` });
		await dialog.getByRole("button", { name: "Unpublish" }).click();
		await expect(dialog).toHaveCount(0);
	}

	// Public list: the author is shown beside the name
	async expectPublicRow(name, author) {
		const row = this.row(name);
		await expect(row).toHaveCount(1);
		await expect(row).toContainText(author);
	}

	async expectPublicSaved(name, saved) {
		const row = this.row(name);
		await expect(row).toBeInViewport({ ratio: 1 });
		if (saved) await expect(row).toContainClass("card--greyedOut");
		else await expect(row).not.toContainClass("card--greyedOut");
	}

	async view(name) {
		await this.row(name).getByRole("button", { name: "View" }).click();
	}

	// The "More" button at the bottom of the public list
	moreButton() {
		return this.page.getByRole("button", { name: "More", exact: true });
	}

	// The preview modal opened by "View"
	preview() {
		const modal = this.page.locator(".modal");
		return {
			root: modal,
			title: modal.getByRole("heading").first(),
			save: () => modal.getByRole("button", { name: "Save", exact: true }).click(),
			back: () => modal.getByRole("button", { name: "Back", exact: true }).click(),
			saveButton: modal.getByRole("button", { name: /^(Save|Saved)$/ }),
			activateButton: modal.getByRole("button", { name: /^Activate(d)?$/ }),
		};
	}
}
