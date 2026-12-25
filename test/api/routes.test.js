// Route inventory: the app's route table must match the endpoints these tests cover. When a route is added or removed,
// this test fails until the list below (and a test for the new route) is updated.
import { describe, expect, it } from "vitest";

import { listRoutes } from "./helpers.js";

// Every endpoint, with the test file that covers it.
const COVERED = [
	"GET /api/health", // health.test.js
	// Better Auth (auth*.test.js), on the paths the app uses only (server/auth.ts AUTH_PATHS)
	"ALL /api/auth/sign-up/email",
	"ALL /api/auth/sign-in/email",
	"ALL /api/auth/sign-out",
	"ALL /api/auth/get-session",
	"ALL /api/auth/delete-user",
	"ALL /api/auth/change-password",
	"ALL /api/auth/revoke-other-sessions",
	"POST /api/sync", // sync.test.js
	"GET /api/library", // library.test.js
	"GET /api/library/summaries",
	"GET /api/library/:id",
	"GET /api/library/mine",
	"DELETE /api/library/:id",
	"POST /api/library",
];

describe("route inventory", () => {
	it("has exactly the 8 contract endpoints (health, sync, library) and Better Auth's 7 paths", () => {
		const routes = listRoutes();
		expect(routes).toHaveLength(15);
		expect([...routes].sort()).toEqual([...COVERED].sort());
	});
});
