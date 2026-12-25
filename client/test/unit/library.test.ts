import { listSummaries, publishToLibrary } from "@/api/library.ts";
import { expect, it, onTestFinished, vi } from "vitest";

import { protocolData } from "./support/builders.ts";

it("ADR 0031: once this tab has published, the browser's kept answers aren't taken without asking", async () => {
	const fetched = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(Response.json([])));
	vi.stubGlobal("fetch", fetched);
	onTestFinished(() => void vi.unstubAllGlobals());
	const caches = () => fetched.mock.calls.map(([, init]) => init.cache);

	await listSummaries({ limit: 21 });
	await publishToLibrary("u1", { protocol: protocolData(), allowRepublish: true });
	await listSummaries({ limit: 21 });
	expect(caches()).toEqual([undefined, undefined, "no-cache"]);
});

it.each([
	["no answer, with a connection", true, /may or may not be published/],
	["no connection", false, /Can't reach the server/],
])("P-31, #423: publishing with %s says so", async (_what, isOnline, text) => {
	const fetched = vi.fn((_url: string, _init: RequestInit) =>
		Promise.reject(new DOMException("signal timed out", "TimeoutError"))
	);
	vi.stubGlobal("fetch", fetched);
	vi.stubGlobal("navigator", { onLine: isOnline });
	onTestFinished(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});
	const sent = publishToLibrary("u1", { protocol: protocolData(), allowRepublish: true });
	await expect(sent).rejects.toThrow(text);
	expect(fetched.mock.calls[0]?.[1].signal).toBeInstanceOf(AbortSignal);
});
