// Vitest runs these projects (M2, docs/ROADMAP.md):
// - api:  characterization tests for the Express API (test/api), against an in-memory MongoDB.
// - shared: unit tests for the code shared by the client and the server (shared/test), e.g. the hybrid logical clock.
// - unit: client unit tests (client/test/unit), resolving the client's `@/` alias (client/vite.config.js) to
//         client/src.
// - data: client tests of the Dexie data layer and the sync service (client/test/unit/data and /sync) in jsdom (window
//         events, localStorage) with fake-indexeddb (client/test/unit/setup-data.ts); /api/sync is a fake server on MSW
//         (client/test/unit/support/).
// - component: React component tests (client/test/component) in jsdom with Testing Library, over fake-indexeddb (a fresh
//         database per test); network calls are mocked
//         with MSW (client/test/component/setup.js).
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const clientSrc = fileURLToPath(new URL("./client/src/", import.meta.url));

export default defineConfig({
	test: {
		projects: [
			{
				test: {
					name: "api",
					include: ["test/api/**/*.test.js"],
					environment: "node",
					globalSetup: ["test/api/global-setup.js"],
					// BETTER_AUTH_SECRET is a dummy, not a secret: it signs the test session cookies; no .env is read.
					// APP_URL is a dummy for the Origin check (the tests send this origin).
					env: {
						BETTER_AUTH_SECRET: "test-better-auth-secret-0123456789abcdef",
						APP_URL: "http://localhost:5055",
						LOG_LEVEL: "silent",
					},
					testTimeout: 20_000,
					hookTimeout: 120_000,
				},
			},
			{
				test: {
					name: "shared",
					include: ["shared/test/**/*.test.ts"],
					environment: "node",
				},
			},
			{
				root: "./client",
				resolve: {
					alias: [{ find: /^@\//, replacement: clientSrc }],
				},
				test: {
					name: "unit",
					include: ["test/unit/**/*.test.{js,ts}"],
					exclude: ["test/unit/data/**", "test/unit/sync/**"],
					environment: "node",
				},
			},
			{
				root: "./client",
				resolve: {
					alias: [{ find: /^@\//, replacement: clientSrc }],
				},
				test: {
					name: "data",
					include: ["test/unit/data/**/*.test.ts", "test/unit/sync/**/*.test.ts"],
					environment: "jsdom",
					setupFiles: ["./test/unit/setup-data.ts"],
					restoreMocks: true,
				},
			},
			{
				root: "./client",
				plugins: [react()],
				resolve: {
					alias: [{ find: /^@\//, replacement: clientSrc }],
				},
				test: {
					name: "component",
					include: ["test/component/**/*.test.{js,jsx}"],
					environment: "jsdom",
					setupFiles: ["./test/component/setup-indexeddb.js", "./test/component/setup.js"],
					css: false,
					restoreMocks: true,
				},
			},
		],
	},
});
