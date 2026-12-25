// ADR 0034, section 1 (#197): the one callback of the data layer. `write()` calls it after its transaction has
// committed; the sync service sets it to schedule a sync. Nothing a sync writes itself calls it, or every sync would
// start another one (that the service sets it, and what a write then triggers, is tested in ../sync/service.test.ts).
import { db } from "@/data/db.ts";
import { readDevice } from "@/data/device.ts";
import { resetDevice } from "@/data/empty-tables.ts";
import { enqueueAll } from "@/data/local-data.ts";
import { countPending, setMeta } from "@/data/meta.ts";
import { getProtocol } from "@/data/protocols.ts";
import {
	applyResponse,
	clearRejectedMarks,
	markRejected,
	pendingChanges,
	setAfterWrite,
} from "@/data/sync-store.ts";
import { putProtocol, write } from "@/data/write.ts";
import type { PulledChange } from "@app/shared";
import Dexie from "dexie";
import { describe, expect, it, vi } from "vitest";

import { ID_A, ID_B, TARGET_X, entryData, protocolData, remoteStamp } from "../support/builders.ts";
import { saveEntry } from "../support/entries.ts";
import { page } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest, openTab } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();

const DATE = "2026-12-04";

describe("the data layer's callback", () => {
	// Has to stay the first test of the file: the callback can be set, but not removed.
	it("ADR 0034: a write before it is set succeeds and waits in the outbox", async () => {
		await saveProtocol(ID_A, protocolData("Early"));
		expect((await getProtocol(ID_A))?.name).toBe("Early");
		expect(await countPending()).toBe(1);
	});

	it("ADR 0034: is called once per write, after the commit", async () => {
		const otherTab = openTab();
		let seen: Promise<unknown> | undefined;
		const afterWrite = vi.fn(() => {
			expect(Dexie.currentTransaction).toBeNull();
			seen = otherTab.protocols.count();
		});
		setAfterWrite(afterWrite);
		await write(db, async () => {
			await putProtocol(db, ID_A, protocolData("A"));
			await putProtocol(db, ID_B, protocolData("B"));
			expect(afterWrite).not.toHaveBeenCalled();
		});
		expect(afterWrite).toHaveBeenCalledTimes(1);
		expect(await seen).toBe(2);

		await saveEntry(DATE, TARGET_X, entryData(DATE, TARGET_X));
		expect(afterWrite).toHaveBeenCalledTimes(2);
	});

	it("ADR 0034: is not called when the transaction rolls back", async () => {
		const afterWrite = vi.fn();
		setAfterWrite(afterWrite);
		await expect(
			write(db, async () => {
				await putProtocol(db, ID_A, protocolData("A"));
				throw new Error("no");
			})
		).rejects.toThrow("no");
		expect(await getProtocol(ID_A)).toBeUndefined();
		expect(await countPending()).toBe(0);
		expect(afterWrite).not.toHaveBeenCalled();
	});

	it("ADR 0034: is not called for pulled records, the outbox's upkeep or emptying the tables", async () => {
		await saveProtocol(ID_A, protocolData("Mine"));
		await setMeta("accountId", "user-1");
		const afterWrite = vi.fn();
		setAfterWrite(afterWrite);

		const device = await readDevice();
		const [mine] = await pendingChanges(device);
		await markRejected([mine!]);
		expect(await pendingChanges(device)).toEqual([]);
		await clearRejectedMarks();
		const pulled: PulledChange = {
			type: "protocol",
			id: ID_B,
			hlc: remoteStamp(0, 1),
			deleted: false,
			data: protocolData("Theirs"),
			rev: 1,
		};
		await applyResponse(device, page([pulled], 1), [mine!], { cursor: 0, epoch: undefined });
		expect((await getProtocol(ID_B))?.name).toBe("Theirs");
		expect(await countPending()).toBe(0);
		await enqueueAll();
		await resetDevice(device, "all");

		expect(afterWrite).not.toHaveBeenCalled();
	});
});
