// M4 step 10 (#96): the starter protocol is a constant with fixed ids, and ensureStarter writes it on the first start. #391
// chose its targets.
//
// Contract these tests fix:
//   @/data/starter-protocol.ts  STARTER_PROTOCOL_ID = "standard"; starterProtocol: ProtocolData (a constant; the record's
//                              data, without the id). Target ids are `standard-<letters>`, level and metric ids are fixed
//                              strings (the same on every start and on every device); icon keys are strings like "chest".
//   @/data/protocols.ts         ensureStarter(database = db): writes the starter protocol record and the settings record
//                              pointing to it, both stamped and queued, when no protocol is saved; otherwise does nothing.
import { db } from "@/data/db.ts";
import { ensureStarter } from "@/data/protocols.ts";
import { STARTER_PROTOCOL_ID, starterProtocol } from "@/data/starter-protocol.ts";
import { ProtocolData } from "@app/shared";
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

	/** Name, metrics with their defaults, and the recovery days of Light, Medium and Hard. */
	const strength = (kg: number) => ({ sets: 3, reps: 10, kg });
	const TARGETS: [string, Record<string, number>, number[]][] = [
		["Walking", { steps: 5000, mins: 45 }, [0, 0, 0]],
		["Mobility", { mins: 15 }, [0, 0, 0]],
		["Balance", { mins: 15 }, [0, 0, 0]],
		["Cardio", { mins: 30, km: 3 }, [0, 0, 1]],
		["Chest", strength(20), [0, 1, 2]],
		["Back", strength(20), [0, 1, 2]],
		["Shoulders", strength(20), [0, 1, 2]],
		["Biceps", strength(10), [0, 1, 2]],
		["Triceps", strength(10), [0, 1, 2]],
		["Core", { sets: 3, reps: 10 }, [0, 1, 2]],
		["Glutes", strength(20), [0, 1, 2]],
		["Quads", strength(20), [0, 1, 2]],
		["Hamstrings", strength(20), [0, 1, 2]],
		["Calves", strength(20), [0, 1, 2]],
		["Stretching", { mins: 15 }, [0, 0, 0]],
	];

	it("P-8: has the 15 targets in the order of a day, with fixed ids standard-<letters>", () => {
		expect(starterProtocol.targets.map((t) => [t.id, t.name])).toEqual(
			TARGETS.map(([name]) => [`standard-${name.toLowerCase()}`, name])
		);
	});

	it.each(TARGETS)("P-8: %s has the metrics %j and recovers in %j days", (name, metrics, days) => {
		const target = starterProtocol.targets.find((t) => t.name === name)!;
		expect(target.metrics.map((m) => [m.label, m.default])).toEqual(Object.entries(metrics));
		expect(target.levels.map((l) => [l.label, l.intensity, l.recovery])).toEqual([
			["Light", 1, days[0]],
			["Medium", 2, days[1]],
			["Hard", 3, days[2]],
		]);
	});

	it("P-8, P-27: steps are a large number, and every other metric a number", () => {
		for (const { label, type } of starterProtocol.targets.flatMap((t) => t.metrics))
			expect(type).toBe(label === "steps" ? "large-number" : "number");
	});

	it("P-8, P-27: no target has a metric called done (Done belongs to the line)", () => {
		for (const f of starterProtocol.targets)
			expect(f.metrics.map((p) => p.label.toLowerCase())).not.toContain("done");
	});

	it("P-14: starts with no sources", () => {
		expect(starterProtocol.sources).toEqual([]);
	});

	it("gives every target an icon key the client's icon set can look up (the lowercase target name)", () => {
		for (const f of starterProtocol.targets) expect(f.icon).toBe(f.name.toLowerCase());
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
