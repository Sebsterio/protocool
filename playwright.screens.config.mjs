// Screenshots of the main screens (ADR 0036): `npm run client-build; npm run test:screens` compares them with the
// committed baselines, `npm run test:screens:update` rewrites those. Local only: fonts render differently on each system,
// and the baselines are from Windows.
import { defineConfig } from "@playwright/test";

import base from "./playwright.config.mjs";

if (process.env.CI || process.platform !== "win32")
	throw new Error(
		"The screenshot baselines are from Windows: run these tests locally, on Windows."
	);

export default defineConfig({
	...base,
	testDir: "test/e2e/screens",
	testMatch: "**/*.screens.js",
	snapshotPathTemplate: "test/e2e/screens/baselines/{arg}{ext}",
	// A missing baseline fails instead of being written
	updateSnapshots: "none",
	expect: {
		// No tolerance: the smallest change of a colour fails
		toHaveScreenshot: { animations: "disabled", caret: "hide", threshold: 0, maxDiffPixels: 0 },
	},
	projects: [
		{
			name: "screens",
			use: {
				...base.projects[0].use,
				viewport: { width: 360, height: 740 },
				// Partial raster redraws only the changed part of a tile and keeps the rest, so the edges of text and
				// corners would depend on when the page painted, and differ by a few pixels between runs
				launchOptions: { args: ["--disable-partial-raster"] },
			},
		},
	],
});
