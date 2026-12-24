import { expect } from "@playwright/test";

export class ProtocolsPage {
	constructor(page) {
		this.page = page;
		this.heading = page.getByRole("heading", { name: "Protocols Page" });
		this.privateTab = page.getByRole("button", { name: "Private", exact: true });
		this.publicTab = page.getByRole("button", { name: "Public", exact: true });
		this.spinner = page.locator(".snippet .spinner__content");
	}

	async expectOpen() {
		await expect(this.heading).toBeVisible();
	}

	async openPrivate() {
		await this.privateTab.click();
		await expect(this.privateTab).toBeDisabled();
	}

	async openPublic() {
		await this.publicTab.click();
		await expect(this.publicTab).toBeDisabled();
	}

	// A list row: the Snippet holding the protocol name text (and its buttons)
	row(name) {
		return this.page
			.locator(".snippet")
			.filter({ has: this.page.getByText(name, { exact: true }) });
	}

	async expectNoRows() {
		await expect(this.page.locator(".snippet")).toHaveCount(0);
	}

	async expectListed(name, times = 1) {
		await expect(this.row(name)).toHaveCount(times);
	}

	async duplicate(name) {
		await this.row(name).getByRole("button", { name: "Duplicate" }).click();
	}

	async edit(name) {
		await this.row(name).getByRole("button", { name: "Edit" }).click();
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

	async expectActivated(name) {
		await expect(this.row(name).getByRole("button", { name: "Activate" })).toBeDisabled();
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
		if (saved) await expect(row).toContainClass("snippet--greyedOut");
		else await expect(row).not.toContainClass("snippet--greyedOut");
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
