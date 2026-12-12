// M4 step 10 (#96): the read hooks are useLiveQuery wrappers, so they follow writes. Two of them are checked here with
// renderHook (the rest wrap the same kind of query and are covered through their query functions).
//
// Contract these tests fix:
//   @/data/protocols.ts  useProtocols(): SavedProtocol[] | undefined   (undefined until the first result)
//   @/data/meta.ts      usePendingCount(): number | undefined        (the outbox size)
import { usePendingCount } from "@/data/meta.ts";
import { ensureStarter, setCurrentProtocol, useProtocols } from "@/data/protocols.ts";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ID_A, protocolData } from "../support/builders.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();
afterEach(cleanup);

describe("useProtocols", () => {
	it("gives the saved protocols, current first, and follows later writes", async () => {
		await ensureStarter();
		const { result } = renderHook(() => useProtocols());
		await waitFor(() => expect(result.current?.map((p) => p.name)).toEqual(["Standard protocol"]));

		await saveProtocol(ID_A, protocolData("Alpha"));
		await waitFor(() =>
			expect(result.current?.map((p) => p.name)).toEqual(["Standard protocol", "Alpha"])
		);

		await setCurrentProtocol(ID_A);
		await waitFor(() =>
			expect(result.current?.map((p) => p.name)).toEqual(["Alpha", "Standard protocol"])
		);
	});
});

describe("usePendingCount", () => {
	it("follows the outbox size", async () => {
		const { result } = renderHook(() => usePendingCount());
		await waitFor(() => expect(result.current).toBe(0));
		await saveProtocol(ID_A, protocolData("Alpha"));
		await waitFor(() => expect(result.current).toBe(1));
	});
});
