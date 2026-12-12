// M4 step 10 (#96): the starter protocol is a constant with fixed ids (converted from state/programs/standardProgram.js,
// no shortid), and ensureStarter writes it on the first start.
//
// Contract these tests fix:
//   @/data/starter-protocol.ts  STARTER_PROTOCOL_ID = "standard"; starterProtocol: ProtocolData (a constant; the record's
//                              data, without the id). Target ids are `standard-<letters>`, level and metric ids are fixed
//                              strings (the same on every start and on every device); icon keys are strings like "arms".
//   @/data/protocols.ts         ensureStarter(database = db): writes the starter protocol record and the settings record
//                              pointing to it, both stamped and queued, when no protocol is saved; otherwise does nothing.
import { db } from "@/data/db.ts";
import { ensureStarter } from "@/data/protocols.ts";
import { STARTER_PROTOCOL_ID, starterProtocol } from "@/data/starter-protocol.ts";
import { ProtocolData } from "@workout-optimizer/shared";
import { describe, expect, it, vi } from "vitest";

import { ID_A, protocolData } from "../support/builders.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();

describe("the starter protocol constant", () => {
	it("P-8: has the fixed id standard", () => {
		expect(STARTER_PROTOCOL_ID).toBe("standard");
	});

	it("is valid protocol data in the shared schema", () => {
		expect(ProtocolData.safeParse(starterProtocol).success).toBe(true);
		expect(starterProtocol.name).toBe("Standard protocol");
	});

	it("P-8: has today's eight targets in today's order, with fixed ids standard-<letters>", () => {
		expect(starterProtocol.targets.map((f) => [f.id, f.name])).toEqual([
			["standard-cardio", "cardio"],
			["standard-arms", "arms"],
			["standard-chest", "chest"],
			["standard-core", "core"],
			["standard-back", "back"],
			["standard-glutes", "glutes"],
			["standard-quads", "quads"],
			["standard-calves", "calves"],
		]);
	});

	it("P-8: keeps today's levels: Light, Medium and Hard with intensities 1 to 3; cardio recovers in 0-0-1 days, the others in 0-1-2", () => {
		for (const f of starterProtocol.targets) {
			expect(f.levels.map((l) => [l.label, l.intensity])).toEqual([
				["Light", 1],
				["Medium", 2],
				["Hard", 3],
			]);
			expect(f.levels.map((l) => l.recovery)).toEqual(f.name === "cardio" ? [0, 0, 1] : [0, 1, 2]);
		}
	});

	it("P-8: has sets, reps and kg (1, 10, 20) for strength and mins and km (20, 2) for cardio, and no done metric", () => {
		const cardio = starterProtocol.targets[0]!;
		expect(cardio.metrics.map((p) => [p.label, p.type, p.default])).toEqual([
			["mins", "number", 20],
			["km", "number", 2],
		]);
		for (const f of starterProtocol.targets.slice(1)) {
			expect(f.metrics.map((p) => [p.label, p.type, p.default])).toEqual([
				["sets", "number", 1],
				["reps", "number", 10],
				["kg", "number", 20],
			]);
		}
	});

	it("P-8, P-27: no target has a metric called done (Done belongs to the line)", () => {
		for (const f of starterProtocol.targets)
			expect(f.metrics.map((p) => p.label.toLowerCase())).not.toContain("done");
	});

	it("P-14: starts with no sources", () => {
		expect(starterProtocol.sources).toEqual([]);
	});

	it("gives every target an icon key the client's icon set can look up (the lowercase target name)", () => {
		for (const f of starterProtocol.targets) expect(f.icon).toBe(f.name);
	});

	it("has unique level and metric ids within each target", () => {
		for (const f of starterProtocol.targets) {
			expect(new Set(f.levels.map((l) => l.id)).size).toBe(f.levels.length);
			expect(new Set(f.metrics.map((p) => p.id)).size).toBe(f.metrics.length);
		}
	});

	it("has the same ids every time the module is loaded (nothing random is generated)", async () => {
		vi.resetModules();
		const again = await import("@/data/starter-protocol.ts");
		expect(again.starterProtocol).toEqual(starterProtocol);
	});
});

describe("ensureStarter", () => {
	it("P-8: on the first start (an empty database) writes the starter protocol and settings pointing to it", async () => {
		await ensureStarter();
		expect(await db.protocols.toArray()).toEqual([
			expect.objectContaining({ id: "standard", deleted: false, data: starterProtocol }),
		]);
		expect(await db.settings.toArray()).toEqual([
			expect.objectContaining({
				id: "settings",
				deleted: false,
				data: { currentProtocolId: "standard" },
			}),
		]);
	});

	it("stamps both records and queues them", async () => {
		await ensureStarter();
		const protocol = (await db.protocols.get("standard"))!;
		const settings = (await db.settings.get("settings"))!;
		const outbox = await db.outbox.orderBy("key").toArray();
		expect(outbox).toEqual([
			{ key: "protocol:standard", type: "protocol", id: "standard", hlc: protocol.hlc },
			{ key: "settings:settings", type: "settings", id: "settings", hlc: settings.hlc },
		]);
	});

	it("does nothing when called again", async () => {
		await ensureStarter();
		const before = [
			await db.protocols.toArray(),
			await db.settings.toArray(),
			await db.outbox.toArray(),
		];
		await ensureStarter();
		expect([
			await db.protocols.toArray(),
			await db.settings.toArray(),
			await db.outbox.toArray(),
		]).toEqual(before);
	});

	it("does nothing when a protocol is saved", async () => {
		await saveProtocol(ID_A, protocolData("Mine"));
		await ensureStarter();
		expect(await db.protocols.get("standard")).toBeUndefined();
	});

	it("P-7: writes the starter again when every protocol has been deleted (only tombstones are left)", async () => {
		await saveProtocol(ID_A, protocolData("Mine"));
		await db.protocols.update(ID_A, { deleted: true, data: undefined });
		await ensureStarter();
		expect(await db.protocols.get("standard")).toMatchObject({
			deleted: false,
			data: starterProtocol,
		});
		expect((await db.settings.get("settings"))?.data).toEqual({ currentProtocolId: "standard" });
	});

	it("P-7: brings the starter back with a newer stamp after it was deleted by a tombstone", async () => {
		await ensureStarter();
		await db.protocols.update("standard", { deleted: true, data: undefined }); // as a pulled tombstone would leave it
		const tombstone = (await db.protocols.get("standard"))!;
		await ensureStarter();
		const record = (await db.protocols.get("standard"))!;
		expect(record.deleted).toBe(false);
		expect(record.hlc > tombstone.hlc).toBe(true);
	});
});
