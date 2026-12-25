// Tests on an Android emulator (test/phone/README.md). The app they test can be another checkout's build: PHONE_APP_DIR.
import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "test/phone/android",
	workers: 1,
	forbidOnly: !!process.env.CI,
	timeout: 180_000,
	expect: { timeout: 20_000 },
	reporter: "list",
	webServer: {
		command: "node test/e2e/server.mjs",
		cwd: process.env.PHONE_APP_DIR || ".",
		url: "http://localhost:5055/",
		env: { E2E_PORT: "5055" },
		reuseExistingServer: false,
		timeout: 180_000,
		stdout: "pipe",
	},
});
