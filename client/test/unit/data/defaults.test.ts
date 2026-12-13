// M4 step 10 (#96), review fixes: the starter protocol and the default settings are written with the floor stamp, so they
// never overwrite an account's own records when pushed (this replaces `dropPristineDefaults`, which only covered a device
// with nothing else on it); and getCurrentProtocol's last fallback.
//
// Contract these tests fix:
//   ensureStarter (and the fallback in deleteProtocol that writes the starter again) stamps the starter protocol and the
//   settings record with `formatHlc({ wall: 0, counter: 0, node })` for this device's node, does not advance
//   meta.clock, and still queues both in the outbox. A record that already exists (a real stamp, a tombstone) keeps
//   getting real stamps. Any real write is newer than a floor stamp.
import { db } from "@/data/db.ts";
import {
	deleteProtocol,
	ensureStarter,
	getCurrentProtocol,
	setCurrentProtocol,
} from "@/data/protocols.ts";
import { clearLocalData } from "@/sync/sync-service.ts";
import { formatHlc, isNewer } from "@workout-optimizer/shared";
import { describe, expect, it } from "vitest";

import { ID_A, ID_B, TARGET_X, protocolData, target } from "../support/builders.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();

const node = async () => {
	const value = (await db.meta.get("node"))?.value;
	if (typeof value !== "string") throw new Error("no node id stored");
	return value;
};

describe("the default records' floor stamp", () => {
	it("the first start stamps the starter and the settings with the floor stamp, queues them and leaves the clock alone", async () => {
		await ensureStarter();
		const floor = formatHlc({ wall: 0, counter: 0, node: await node() });
		expect((await db.protocols.get("standard"))?.hlc).toBe(floor);
		expect((await db.settings.get("settings"))?.hlc).toBe(floor);
		expect((await db.outbox.get("protocol:standard"))?.hlc).toBe(floor);
		expect((await db.outbox.get("settings:settings"))?.hlc).toBe(floor);
		expect(await db.meta.get("clock")).toBeUndefined();
	});

	it("any real edit is newer than a default", async () => {
		await ensureStarter();
		const floor = (await db.protocols.get("standard"))!.hlc;
		await saveProtocol(ID_A, protocolData("Alpha"));
		expect(isNewer((await db.protocols.get(ID_A))!.hlc, floor)).toBe(true);
		await setCurrentProtocol(ID_A);
		expect(isNewer((await db.settings.get("settings"))!.hlc, floor)).toBe(true);
	});

	it("editing the starter or changing the current protocol gives real stamps (it is a choice now)", async () => {
		await ensureStarter();
		const floor = (await db.protocols.get("standard"))!.hlc;
		await saveProtocol("standard", protocolData("Standard protocol", [target(TARGET_X)]));
		expect((await db.protocols.get("standard"))!.hlc).not.toBe(floor);
	});

	it("clearing the local data writes the defaults again with the floor stamp of the new node", async () => {
		await ensureStarter();
		await saveProtocol(ID_A, protocolData("Alpha"));
		await clearLocalData();
		const floor = formatHlc({ wall: 0, counter: 0, node: await node() });
		expect((await db.protocols.get("standard"))?.hlc).toBe(floor);
		expect((await db.settings.get("settings"))?.hlc).toBe(floor);
	});

	it("a starter that was deleted (a real tombstone) comes back with a real stamp, not the floor", async () => {
		await ensureStarter();
		await saveProtocol(ID_A, protocolData("Alpha"));
		await deleteProtocol("standard");
		const tombstone = (await db.protocols.get("standard"))!.hlc;
		await deleteProtocol(ID_A); // the last protocol: the starter is written again
		const back = (await db.protocols.get("standard"))!;
		expect(back.deleted).toBe(false);
		expect(isNewer(back.hlc, tombstone)).toBe(true);
	});
});

describe("getCurrentProtocol, last fallback", () => {
	it("A-5: is the first saved protocol by name when the settings name a missing protocol and there is no starter", async () => {
		await saveProtocol(ID_B, protocolData("Beta", [target(TARGET_X)]));
		await saveProtocol(ID_A, protocolData("Alpha"));
		await setCurrentProtocol(ID_B);
		await db.protocols.update(ID_B, { deleted: true, data: undefined });
		expect((await getCurrentProtocol())?.name).toBe("Alpha");
	});
});
