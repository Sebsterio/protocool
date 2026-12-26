// Setup for the component project: a fresh Dexie database for every test (the in-memory IndexedDB is setup-indexeddb.js), jest-dom
// matchers, an MSW server that rejects any request without a handler, RTL cleanup after each test, and a failure on any
// console.error or console.warn. The spies record every call, even when a test mocks console itself, so a test that must
// log an error or warning needs an explicit opt-out added here.
import { DB_NAME, db } from "@/data/db.ts";
import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import Dexie from "dexie";
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from "vitest";

import { server } from "./server.js";

// `getByText` finds what is on the screen, not its copy for screen readers (utils/announce.ts)
configure({ defaultIgnore: "script, style, #announcer" });

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));

// The app loads the Entry modal's code soon after its start (`preloadPages`), so the tests open it without a spinner too.
// Not a static import, which would come before a test file's mocks
beforeAll(async () => {
	const { EntryModal } = await import("@/containers/pages.ts");
	EntryModal.preload();
	await import("@/containers/entry-modal");
});

// A test that must log an error or warning pushes a RegExp here (e.g. a render error caught by an error boundary);
// matching calls are ignored for that test only.
globalThis.expectedConsole = [];

let errorSpy;
let warnSpy;
beforeEach(async () => {
	// A new, empty database: the app's first start (the tests seed what they need, see seed.js)
	db.close();
	await Dexie.delete(DB_NAME);
	await db.open();
	localStorage.clear();
	errorSpy = vi.spyOn(console, "error");
	warnSpy = vi.spyOn(console, "warn");
});
afterEach(() => {
	cleanup();
	server.resetHandlers();
	const expected = globalThis.expectedConsole;
	globalThis.expectedConsole = [];
	const logged = [...errorSpy.mock.calls, ...warnSpy.mock.calls].filter(
		(args) => !expected.some((pattern) => pattern.test(args.map(String).join(" ")))
	);
	errorSpy.mockRestore();
	warnSpy.mockRestore();
	expect(logged, "unexpected console.error or console.warn").toEqual([]);
});
afterAll(() => server.close());
