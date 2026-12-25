import { onlineManager } from "@tanstack/react-query";
import { expect, it, onTestFinished, vi } from "vitest";

it("P-36: after an offline start, the first connection counts as one", async () => {
	vi.stubGlobal("navigator", { onLine: false });
	onTestFinished(() => {
		vi.unstubAllGlobals();
		onlineManager.setOnline(true);
	});
	await import("@/api/query-client.ts");
	expect(onlineManager.isOnline()).toBe(false);
});
