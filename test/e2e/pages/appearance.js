import { expect } from "@playwright/test";

export const THEMES = ["sky", "mint", "ember"];
/** The 6 combinations of theme and mode (A-10, A-11). */
export const COMBINATIONS = THEMES.flatMap((theme) =>
	["light", "dark"].map((colorMode) => ({ theme, colorMode }))
);

// The theme and the mode (A-10, A-11, A-13), set through the device's storage, where the app keeps them.
export class Appearance {
	constructor(page) {
		this.page = page;
		this.root = page.locator("html");
	}

	// For the next page load
	async saveBeforeLoad(appearance) {
		await this.page.addInitScript(
			(value) => globalThis.localStorage.setItem("appearance", value),
			JSON.stringify(appearance)
		);
	}

	// For the first page load only: changes made after it survive a reload
	async startWith(appearance) {
		await this.page.addInitScript((value) => {
			if (globalThis.origin === "null") return; // about:blank has no storage
			if (!globalThis.localStorage.getItem("appearance"))
				globalThis.localStorage.setItem("appearance", value);
		}, JSON.stringify(appearance));
	}

	// On the open page: what the app sees when another tab saves a change
	async changeFromAnotherTab(appearance) {
		await this.page.evaluate((newValue) => {
			globalThis.localStorage.setItem("appearance", newValue);
			globalThis.dispatchEvent(
				new globalThis.StorageEvent("storage", { key: "appearance", newValue })
			);
		}, JSON.stringify(appearance));
		await expect(this.root).toHaveAttribute("data-theme", appearance.theme);
		await expect(this.root).toHaveAttribute("data-mode", appearance.colorMode);
	}

	async expectBackground(rgb) {
		await expect(this.root).toHaveCSS("background-color", rgb);
		await expect(this.page.locator('meta[name="theme-color"]')).toHaveAttribute("content", rgb);
	}

	// Whether the browser has drawn anything since the page was opened
	async hasPainted() {
		return this.page.evaluate(
			() => globalThis.performance.getEntriesByName("first-paint").length > 0
		);
	}

	async expectAppNotStarted() {
		await expect(this.page.locator("#root")).toBeEmpty();
	}

	// The colour on the screen, not the computed one: of the top left pixel
	async paintedColour() {
		const shot = await this.page.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 } });
		return this.page.evaluate(
			async (src) => {
				const image = new globalThis.Image();
				image.src = src;
				await image.decode();
				const canvas = globalThis.document.createElement("canvas").getContext("2d");
				canvas.drawImage(image, 0, 0);
				const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
				return `rgb(${r}, ${g}, ${b})`;
			},
			`data:image/png;base64,${shot.toString("base64")}`
		);
	}
}
