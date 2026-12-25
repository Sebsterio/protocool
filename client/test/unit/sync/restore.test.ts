// #338, ADR 0020 (amendment of 2026-12-25): the server was restored from a backup. Its answers name its data (`epoch`);
// another name than the device knows makes it send everything again and pull from the beginning.
import { db } from "@/data/db.ts";
import { startOverIn } from "@/data/local-data.ts";
import { countPending, getCursor, getMeta, setCursor, setMeta } from "@/data/meta.ts";
import { getSyncStatus, syncNow } from "@/sync/sync-service.ts";
import type { SyncRequest, SyncResponse } from "@app/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { flushIo, until } from "../support/async.ts";
import { ID_A, ID_B, protocolData, remoteStamp } from "../support/builders.ts";
import { fakeSyncServer, page, storedFrom } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const fake = fakeSyncServer();
const harness = syncHarness();

const OLD = "aaaaaaaa-0000-4000-8000-000000000001";
const NEW = "aaaaaaaa-0000-4000-8000-000000000002";
const NEWER = "aaaaaaaa-0000-4000-8000-000000000003";

/** The empty answer of a pull, and the answer to a push of which all was stored, from a server with this epoch. */
const nothing = (cursor: number, epoch: string | undefined) => ({ ...page([], cursor), epoch });
const stored =
	(firstRev: number, epoch: string) =>
	(request: SyncRequest): SyncResponse => ({ ...storedFrom(firstRev)(request), epoch });
const theirs = (rev: number, name = "Theirs", id = ID_B, stamp = remoteStamp(-60_000)) =>
	({ type: "protocol", id, hlc: stamp, deleted: false, data: protocolData(name), rev }) as const;
const nameOf = async (id: string) => (await db.protocols.get(id))?.data?.name;
const sentIds = () => fake.pushes().map((r) => r.changes.map((c) => c.id));
/** Runs the sync on start, and waits for it. */
const sync = async () => {
	harness.start();
	await flushIo();
	await until(() => getSyncStatus() !== "syncing");
	await flushIo();
};

describe("#338: after a restore", () => {
	// Synced at revision 51, and nothing is unsent
	beforeEach(async () => {
		await saveProtocol(ID_A, protocolData("Mine"));
		await db.outbox.clear();
		await setCursor(51);
		await setMeta("epoch", OLD);
	});

	it("a device sends everything again and fetches what it missed, also when its cursor looks valid", async () => {
		// Other devices have raised the counter past 51 since the restore
		fake.pull(51, nothing(51, NEW));
		fake.push(0, (request) => ({
			...stored(61, NEW)(request),
			changes: [theirs(40), { ...request.changes[0]!, rev: 61 }],
		}));
		fake.pull(61, nothing(61, NEW));
		await sync();
		expect(sentIds()).toEqual([[ID_A]]);
		expect(await nameOf(ID_B)).toBe("Theirs");
		expect(await countPending()).toBe(0);
		expect(await getCursor()).toBe(61);
		expect(await getMeta("epoch")).toBe(NEW);
		expect(getSyncStatus()).toBe("idle");
	});

	it("an unsent change is sent with everything else, and the first answer isn't taken for it", async () => {
		await saveProtocol(ID_B, protocolData("New"));
		fake.push(51, stored(4, NEW));
		fake.push(0, stored(5, NEW));
		fake.pull(6, nothing(6, NEW));
		await sync();
		expect(sentIds()).toEqual([[ID_B], [ID_A, ID_B]]);
		expect(await countPending()).toBe(0);
	});

	it("an older version on the server doesn't replace the device's", async () => {
		fake.pull(51, { ...page([theirs(2, "From the backup", ID_A)], 2), epoch: NEW });
		fake.push(0, stored(3, NEW));
		fake.pull(3, nothing(3, NEW));
		await sync();
		expect(await nameOf(ID_A)).toBe("Mine");
	});

	it("a mark that names a revision from before is dropped", async () => {
		await db.protocols.update(ID_A, { answeredAfter: 2 });
		await db.transaction("rw", db.allTables, () => startOverIn(NEW, db));
		expect(await db.protocols.get(ID_A)).not.toHaveProperty("answeredAfter");
	});

	it.each([
		["the new epoch", NEW],
		["the old epoch", OLD],
		["no epoch (an older server)", undefined],
	])(
		"an answer with %s, to a request from before another tab started over, isn't applied",
		async (_, epoch) => {
			fake.pull(51, async () => {
				await db.transaction("rw", db.allTables, () => startOverIn(NEW, db));
				return { ...page([theirs(55)], 55), epoch };
			});
			fake.push(0, stored(56, NEW)); // from 0, not from 55
			fake.pull(56, nothing(56, NEW));
			await sync();
			expect(sentIds()).toEqual([[ID_A]]);
			expect(await getMeta("epoch")).toBe(NEW);
			expect(getSyncStatus()).toBe("idle");
		}
	);

	it("a server that names its data anew each time ends in an error, not in a loop", async () => {
		fake.pull(51, nothing(51, NEW));
		fake.push(0, stored(1, NEWER));
		fake.push(0, stored(1, NEW));
		await sync();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(1);
	});

	it("the same epoch, or none (an older server), changes nothing", async () => {
		fake.pull(51, nothing(51, OLD));
		fake.pull(51, nothing(52, undefined));
		await sync();
		await syncNow();
		expect(fake.pushes()).toEqual([]);
		expect(await getCursor()).toBe(52);
		expect(await getMeta("epoch")).toBe(OLD);
	});
});

it("#338: a device that knows no epoch takes the first one, and sends nothing again", async () => {
	await saveProtocol(ID_A, protocolData("Mine"));
	await db.outbox.clear();
	await setCursor(51);
	fake.pull(51, { ...page([theirs(52)], 52), epoch: OLD });
	await sync();
	expect(fake.pushes()).toEqual([]);
	expect(await nameOf(ID_B)).toBe("Theirs");
	expect(await getCursor()).toBe(52);
	expect(await getMeta("epoch")).toBe(OLD);
});
