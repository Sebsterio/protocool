import { listLibrary, publishToLibrary } from "@/api/library.ts";
import { expect, it, onTestFinished, vi } from "vitest";

import { protocolData } from "./support/builders.ts";

it("ADR 0031: once this tab has published, the browser's kept answers aren't taken without asking", async () => {
	const fetched = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(Response.json([])));
	vi.stubGlobal("fetch", fetched);
	onTestFinished(() => void vi.unstubAllGlobals());
	const caches = () => fetched.mock.calls.map(([, init]) => init.cache);

	await listLibrary({ limit: 21 });
	await publishToLibrary("u1", { protocol: protocolData(), allowRepublish: true });
	await listLibrary({ limit: 21 });
	expect(caches()).toEqual([undefined, undefined, "no-cache"]);
});
