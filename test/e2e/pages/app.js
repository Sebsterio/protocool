import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

// The page chrome shared by every screen: header navigation, the alert bar.
export class App {
	constructor(page) {
		this.page = page;
		this.header = page.locator("header");
	}

	navLink(name) {
		return this.header.getByRole("link", { name, exact: true });
	}

	/** What screen readers were last told (utils/announce.ts). */
	async expectAnnounced(text) {
		await expect(this.page.locator("#announcer")).toHaveText(text);
	}

	async goTo(name) {
		await this.navLink(name).click();
	}

	// The mouse and not `click()`, which aims again when something covers the link
	async expectLinksTakeTheirTaps() {
		for (const name of ["Protocols", "Statistics", "Account", "Settings", "Tracker"]) {
			const link = this.navLink(name);
			const { x, y, width, height } = await link.boundingBox();
			for (const at of [x + 8, x + width / 2, x + width - 8]) {
				await this.navLink(name === "Tracker" ? "Settings" : "Tracker").press("Enter");
				await expect(link).not.toHaveAttribute("aria-current");
				await this.page.mouse.click(at, y + height / 2);
				await expect(link).toHaveAttribute("aria-current", "page");
			}
		}
	}

	heading(name) {
		return this.page.getByRole("heading", { name });
	}

	// What shows in place of the app when it can't start (A-4)
	startProblem(title) {
		return this.page.getByRole("heading", { name: title });
	}

	// What shows in place of a page that broke or whose code couldn't be loaded
	pageFailed() {
		return this.page.getByText("This page failed to load.");
	}
	dialogFailed() {
		return this.page.getByRole("dialog").getByText("This dialog failed to load.");
	}
	async tryAgain() {
		await this.page.getByRole("button", { name: "Try again" }).click();
	}

	// The service worker is in place, with every file of the app
	async expectWorksOffline() {
		await expect
			.poll(() => this.page.evaluate(() => navigator.serviceWorker.controller?.state))
			.toBe("activated");
	}

	// The bar that offers a new version (A-17)
	updateOffer() {
		return this.page.getByText("A new version of the app is ready.");
	}
	async reloadToUpdate() {
		await this.page.getByRole("button", { name: "Reload" }).click();
	}
	/** The history has the steps of an open dialog (A-22). */
	async expectDialogStep() {
		await expect
			.poll(() => this.page.evaluate(() => !!globalThis.history.state?.dialogStep))
			.toBe(true);
	}

	/** The history has no step of a dialog (A-22). It goes a moment after the dialog has closed. */
	async expectNoDialogStep() {
		await expect
			.poll(() => this.page.evaluate(() => !!globalThis.history.state?.dialogStep))
			.toBe(false);
	}

	/** The page has the focus, not `<body>`, from where Tab would start over. */
	async expectPageFocused() {
		await expect(this.page.getByRole("main")).toBeFocused();
	}

	async updateLater() {
		await this.page.getByRole("button", { name: "Later" }).click();
	}

	// The version that DeployedApp.deploy gave the page of this tab; null for the first one
	version() {
		return this.page.locator("html").getAttribute("data-version");
	}

	// Coming back to the tab makes the app look for a new version. Headless tabs are always visible, so this only tells it
	async returnToTab() {
		await this.page.evaluate(() =>
			globalThis.document.dispatchEvent(new Event("visibilitychange"))
		);
	}

	/** Everything that tells the user something by itself: alerts, toasts, banners and questions. */
	messages() {
		return this.page
			.getByRole("alert")
			.or(this.page.getByRole("status"))
			.or(this.page.getByRole("alertdialog"))
			.filter({ hasText: /\S/ });
	}

	// Compares the page with its committed screenshot, to the pixel
	async capture(name, { hover } = {}) {
		const { page } = this;
		if (hover) {
			await hover.hover();
			await expect(hover.and(page.locator(":hover"))).toBeVisible();
		} else {
			await page.mouse.move(-10, -10);
			await expect(page.locator(":hover")).toHaveCount(0);
		}
		await page.evaluate(() =>
			Promise.all([...globalThis.document.images].map((image) => image.decode()))
		);
		const file = `${name}.png`;
		await expect(page).toHaveScreenshot(file);
		// The line above waits until the page settles, but ignores changes to antialiased pixels at any threshold.
		// Equal pixels give equal bytes, so compare those too.
		const shot = await page.screenshot({ animations: "disabled", caret: "hide", scale: "css" });
		const info = test.info();
		const baseline = await readFile(info.snapshotPath(file, { kind: "screenshot" }));
		if (!shot.equals(baseline)) {
			await info.attach(`${name}-exact`, { body: shot, contentType: "image/png" });
			throw new Error(`${file} differs from its baseline in antialiased pixels only`);
		}
	}

	async expectHeaderVisible() {
		await expect(this.navLink("Tracker")).toBeVisible();
	}

	async expectHeaderGone() {
		await expect(this.header).toHaveCount(0);
	}

	// The red bar's error message. The element doesn't exist when there is no error, so check absence with
	// toHaveCount(0).
	alertText() {
		return this.page.locator(".alert__message");
	}

	// What assistive technology announces; its X
	announcement() {
		return this.page.getByRole("alert");
	}
	dismissAlertButton() {
		return this.page.getByRole("button", { name: "Dismiss message" });
	}

	// Whether the message is what the user sees at its place, with nothing (a dialog, its backdrop) over it
	async expectAlertOnTop() {
		await expect(this.alertText()).toBeVisible();
		const isOnTop = await this.alertText().evaluate((element) => {
			const { left, top, width, height } = element.getBoundingClientRect();
			return element.contains(
				element.ownerDocument.elementFromPoint(left + width / 2, top + height / 2)
			);
		});
		expect(isOnTop).toBe(true);
	}

	// Presses Tab through the dialog and past its end: the focus is never on the page behind it
	async expectTabStaysIn(dialog) {
		let inDialog = 0;
		for (let i = 0; i < 40; i++) {
			await this.page.keyboard.press("Tab");
			const where = await dialog.evaluate((element) => {
				const { activeElement, body } = element.ownerDocument;
				if (element.contains(activeElement)) return "dialog";
				return activeElement === body ? "browser" : activeElement.outerHTML;
			});
			if (where === "dialog") inDialog++;
			else expect(where).toBe("browser");
		}
		expect(inDialog).toBeGreaterThan(2);
	}

	async expectFocusInPage() {
		const main = this.page.getByRole("main");
		await expect
			.poll(() => main.evaluate((e) => e.contains(e.ownerDocument.activeElement)))
			.toBe(true);
	}

	// Presses Tab until the alert's X has the focus; fails if it can't be reached
	async tabToDismissAlert() {
		const isFocused = () =>
			this.dismissAlertButton().evaluate(
				(element) => element === element.ownerDocument.activeElement
			);
		for (let i = 0; i < 100 && !(await isFocused()); i++) await this.page.keyboard.press("Tab");
		await expect(this.dismissAlertButton()).toBeFocused();
	}
}
