import { listOwnPublished, listSummaries, publishToLibrary, unpublish } from "@/api/library.ts";
import { ACCOUNT_HEADER } from "@app/shared";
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

it("#479: publishing while it is paused gives the server's own message", async () => {
	const error = { code: "unavailable", message: "Publishing is paused at the moment." };
	vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ error }, { status: 503 })));
	onTestFinished(() => void vi.unstubAllGlobals());
	const sent = publishToLibrary("u1", { protocol: protocolData(), allowRepublish: true });
	await expect(sent).rejects.toMatchObject({ status: 503, body: { error } });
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

it("P-36, #222: the account's own list and Unpublish name the account, and give up when the server hangs", async () => {
	const fetched = vi.fn((_url: string, _init: RequestInit) =>
		Promise.resolve(Response.json({ published: [], max: 5 }))
	);
	vi.stubGlobal("fetch", fetched);
	onTestFinished(() => void vi.unstubAllGlobals());
	await listOwnPublished("u1");
	await unpublish("u1", "5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4");
	expect(fetched.mock.calls.map(([url, { method }]) => `${method} ${url}`)).toEqual([
		"GET /api/library/mine",
		"DELETE /api/library/5b0c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4",
	]);
	for (const [, { headers, signal }] of fetched.mock.calls) {
		expect(headers).toMatchObject({ [ACCOUNT_HEADER]: "u1" });
		expect(signal).toBeInstanceOf(AbortSignal);
	}
});
