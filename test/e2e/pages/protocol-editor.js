import { expect } from "@playwright/test";

import { App } from "./app.js";
import { expectColumns } from "./layout.js";

export class ProtocolEditor {
	// The editor's URL is /protocols/<id>/edit
	static urlPattern = /\/protocols\/[^/]+\/edit$/;
	// The URL from before ids were in it; it redirects to the protocols page
	static legacyPath = "/edit-program";

	static pathFor(protocolId) {
		return `/protocols/${protocolId}/edit`;
	}

	constructor(page) {
		this.page = page;
		this.urlPattern = ProtocolEditor.urlPattern;
		this.heading = page.getByRole("heading", { name: "Edit protocol" });
		this.nameInput = page.getByLabel("Name", { exact: true });
		this.descriptionInput = page.getByLabel("Description", { exact: true });
		this.saveButton = page.getByRole("button", { name: "Save", exact: true });
		this.cancelButton = page.getByRole("button", { name: "Cancel", exact: true });
		this.doneButton = page.getByRole("button", { name: "Done", exact: true });
		this.addTargetButton = page.getByRole("button", { name: "Add target", exact: true });
		this.publishButton = page.getByRole("button", {
			name: /^(Publish|Publishing|Published|Update)$/,
		});
		this.publishDialog = page.getByRole("alertdialog", { name: /^(Publish|Update) / });
		// Inside the "Edit Target" modal
		this.targetSaveButton = page
			.locator(".modal")
			.getByRole("button", { name: "Save", exact: true });
	}

	// A full page load of the editor for `protocolId`
	async goto(protocolId) {
		await this.page.goto(ProtocolEditor.pathFor(protocolId));
	}

	async gotoLegacy() {
		await this.page.goto(ProtocolEditor.legacyPath);
	}

	async expectOpen() {
		await expect(this.heading).toBeVisible();
	}

	async expectNotRendered() {
		await expect(this.heading).toHaveCount(0);
	}

	async rename(name) {
		await this.nameInput.fill(name);
	}

	async describe(text) {
		await this.descriptionInput.fill(text);
	}

	async descriptionSize() {
		return this.descriptionInput.evaluate(({ clientHeight, scrollHeight }) => ({
			clientHeight,
			scrollHeight,
		}));
	}

	async save() {
		await this.saveButton.click();
	}

	async openPublish() {
		await this.publishButton.click();
		await expect(this.publishDialog).toBeVisible();
	}

	async publish() {
		await this.openPublish();
		await this.confirmPublish();
	}

	async confirmPublish() {
		await this.publishDialog.getByRole("button", { name: "Publish", exact: true }).click();
	}

	async expectPublished() {
		await expect(this.publishButton).toHaveText("Published");
		await expect(this.publishButton).toBeDisabled();
	}

	async update() {
		await expect(this.publishButton).toHaveText("Update");
		await this.openPublish();
		await this.publishDialog.getByRole("button", { name: "Update", exact: true }).click();
		await this.expectPublished();
	}

	async done() {
		await this.doneButton.click();
	}

	/** How many targets are beside each other. */
	async expectTargetColumns(count) {
		await expectColumns(this.page.locator(".cards"), count);
	}

	/** The targets are to the right of the name and the description, or else below them. */
	async expectTargetsBeside(beside) {
		const save = await this.saveButton.boundingBox();
		const targets = await this.page.locator(".cards").boundingBox();
		if (beside) expect(targets.x).toBeGreaterThan(save.x + save.width);
		else expect(targets.y).toBeGreaterThan(save.y + save.height);
	}

	/** Each of a target's buttons can be pressed; `trial` doesn't press them. */
	async expectTargetButtonsReachable(name) {
		for (const label of ["Up", "Down", "Edit", "Duplicate", "Delete"])
			await this.targetRow(name)
				.getByRole("button", { name: label, exact: true })
				.click({ trial: true, timeout: 5000 });
	}

	/** Tab from the nav bar to Done, with the page scrolled down: the page stays where it is. */
	async expectDoneKeepsScroll() {
		const scroller = this.page.locator(".page");
		await scroller.evaluate((el) => (el.scrollTop = 300));
		await this.page.getByRole("link", { name: "Account" }).focus();
		await this.page.keyboard.press("Tab");
		await expect(this.doneButton).toBeFocused();
		expect(await scroller.evaluate((el) => el.scrollTop)).toBe(300);
	}

	/** Shift+Tab from the last target up to Name: the header never covers the control with the focus. */
	async expectHeaderClearOfFocus(lastTarget) {
		const header = this.page.locator(".protocol-menu__header");
		await this.targetRow(lastTarget).getByRole("button", { name: "Delete" }).focus();
		for (let i = 0; i < 100; i++) {
			const focused = await this.page.locator(":focus").boundingBox();
			const { y, height } = await header.boundingBox();
			expect(focused.y).toBeGreaterThanOrEqual(y + height);
			if (await this.nameInput.evaluate((el) => el === globalThis.document.activeElement)) return;
			await this.page.keyboard.press("Shift+Tab");
		}
		throw new Error("Shift+Tab never reached Name");
	}

	// ----- targets -----

	targetRow(name) {
		return this.page.locator(".card").filter({ has: this.page.getByText(name, { exact: true }) });
	}

	editButton(name) {
		return this.targetRow(name).getByRole("button", { name: "Edit" });
	}

	async editTarget(name) {
		await this.editButton(name).click();
		await expect(this.page.getByRole("heading", { name: "Edit Target" })).toBeVisible();
	}

	// ----- Add target's ready-made targets (P-39) -----

	libraryDialog() {
		return this.page.getByRole("dialog", { name: "Add targets" });
	}

	async openLibrary() {
		await this.addTargetButton.click();
		await expect(this.libraryDialog()).toBeVisible();
	}

	async chooseCategory(name) {
		await this.libraryDialog().getByRole("button", { name, exact: true }).click();
	}

	async searchLibrary(text) {
		await this.libraryDialog().getByLabel("Search").fill(text);
	}

	async tickReadyMade(name) {
		await this.libraryDialog().getByRole("checkbox", { name, exact: true }).check();
	}

	async untickReadyMade(name) {
		await this.libraryDialog().getByRole("checkbox", { name, exact: true }).uncheck();
	}

	async addTicked(count) {
		await this.libraryDialog()
			.getByRole("button", { name: `Add ${count}`, exact: true })
			.click();
		await expect(this.libraryDialog()).toHaveCount(0);
	}

	async chooseCustomTarget() {
		await this.libraryDialog().getByRole("button", { name: "Custom target" }).click();
	}

	async expectCustomTargetOpen() {
		await expect(this.page.getByRole("heading", { name: "Add Target" })).toBeVisible();
	}

	async openCustomTarget() {
		await this.chooseCustomTarget();
		await this.expectCustomTargetOpen();
	}

	async expectLibraryClosed() {
		await expect(this.libraryDialog()).toHaveCount(0);
		await expect(this.targetDialog()).toHaveCount(0);
	}

	async expectLibraryButtonsReachable() {
		for (const name of ["Cancel", "Custom target", /^Add/])
			await expect(this.libraryDialog().getByRole("button", { name })).toBeInViewport({ ratio: 1 });
	}

	async archiveTarget(name) {
		await this.targetRow(name).getByRole("button", { name: "Delete" }).click();
		await this.page.getByRole("alertdialog").getByRole("button", { name: "Archive" }).click();
		await expect(this.targetRow(name)).toHaveCount(0);
	}

	// "Delete" among P-21's choices: the target goes, and its entries with it
	async deleteTarget(name) {
		await this.targetRow(name).getByRole("button", { name: "Delete" }).click();
		await this.page
			.getByRole("alertdialog")
			.getByRole("button", { name: "Delete", exact: true })
			.click();
		await expect(this.targetRow(name)).toHaveCount(0);
	}

	async hideAndRevealTarget(name) {
		await this.targetRow(name).getByRole("button", { name: "Delete" }).click();
		await this.page.getByRole("alertdialog").getByRole("button", { name: "Hide" }).click();
		await this.page.getByRole("button", { name: "Hidden (1)" }).click();
		const show = this.targetRow(name).getByRole("button", { name: /Show/ });
		await show.scrollIntoViewIfNeeded();
		await expect(show).toBeInViewport();
	}

	async openTargetTab(name) {
		const dialog = this.targetDialog();
		await dialog.getByRole("button", { name, exact: true }).click();
		const content = {
			Description: this.targetName(),
			Icon: dialog.getByRole("group", { name: "Icon" }),
			Metrics: dialog.getByRole("button", { name: "New metric" }),
			Levels: dialog.getByRole("button", { name: "New level" }),
		};
		await expect(content[name]).toBeVisible();
	}

	/** In the Metrics tab, with rows counted from 1 (P-27). */
	async setMetric(row, type, value) {
		await this.targetDialog().getByLabel(`Metric ${row} type`).selectOption({ label: type });
		await this.targetDialog().getByLabel(`Metric ${row} default`).fill(String(value));
	}

	async expectAlert(message) {
		await expect(this.page.getByText(message)).toBeVisible();
	}

	async focusFirstIcon() {
		const group = this.targetDialog().getByRole("group", { name: "Icon" });
		await this.targetDialog().getByRole("button", { name: "Levels", exact: true }).press("Tab");
		await expect(group.getByRole("button").first()).toBeFocused();
	}

	// Inside the "Edit Target" modal (Description tab)
	targetDescription() {
		return this.page.locator(".modal").getByLabel("description", { exact: true });
	}

	targetName() {
		return this.page.locator(".modal").getByLabel("name", { exact: true });
	}

	targetDialog() {
		return this.page.getByRole("dialog", { name: "Target" });
	}

	async cancelTarget() {
		await this.page.locator(".modal").getByRole("button", { name: "Cancel", exact: true }).click();
		await expect(this.page.getByRole("heading", { name: "Edit Target" })).toHaveCount(0);
	}

	/** Both presses in one go, before the dialog's steps in the history are gone (A-22). */
	async cancelTargetAndDone() {
		await new App(this.page).expectDialogStep();
		const cancel = this.page.locator(".modal").getByRole("button", { name: "Cancel", exact: true });
		// Hidden from the accessibility tree while the dialog is open
		const done = this.page.getByRole("button", { name: "Done", exact: true, includeHidden: true });
		await cancel.evaluate(
			(first, second) => {
				first.click();
				second.click();
			},
			await done.first().elementHandle()
		);
	}

	async saveTarget() {
		await this.targetSaveButton.click();
		await expect(this.page.getByRole("heading", { name: "Edit Target" })).toHaveCount(0);
	}
}
