// M4 step 10 (#96): saved protocols, the current protocol, removing, duplicating and saving a library protocol.
//
// Contract these tests fix:
//   @/data/protocols.ts
//     deleteProtocol(id, database = db, options = {}): Promise<void>   tombstone; if it was the current protocol, switches
//                                                              (see below) in the same transaction. The options
//                                                              (`deleteData`) are tested in entry-model.test.ts
//     setCurrentProtocol(id, database = db): Promise<void>      writes the settings record { currentProtocolId: id }
//     duplicateProtocol(id, database = db): Promise<string>     the new protocol's id (a UUID)
//     saveLibraryProtocol(pub: PublicProtocol, database = db): Promise<void>
//     activateLibraryProtocol(pub: PublicProtocol, database = db): Promise<void>   saves it if needed and makes it current
//     ensureStarter(database = db): Promise<void>
//     listSavedProtocols(database = db): Promise<SavedProtocol[]> SavedProtocol = ProtocolData & { id }; live protocols only;
//                                                              the current protocol first, the rest by name (localeCompare)
//     getProtocol(id, database = db): Promise<SavedProtocol | undefined>   undefined for a tombstone or an unknown id
//     getCurrentProtocol(database = db): Promise<SavedProtocol | undefined>
//   The hooks useProtocols(), useProtocol(id), useCurrentProtocol() are useLiveQuery wrappers of the three readers.
//   Switching rule when the current protocol is removed: the first of the remaining saved protocols by name; with none
//   left, the starter protocol is written again and becomes current.
//   Current protocol = settings.currentProtocolId; if that is unset, missing or deleted, the `standard` protocol.
import { db } from "@/data/db.ts";
import { importedTargetId, uuidV5 } from "@/data/ids.ts";
import {
	activateLibraryProtocol,
	deleteProtocol,
	duplicateProtocol,
	ensureStarter,
	getCurrentProtocol,
	getProtocol,
	listSavedProtocols,
	saveLibraryProtocol,
	setCurrentProtocol,
} from "@/data/protocols.ts";
import { starterProtocol } from "@/data/starter-protocol.ts";
import { ProtocolData } from "@workout-optimizer/shared";
import type { PublicProtocol } from "@workout-optimizer/shared";
import { describe, expect, it } from "vitest";

import {
	ID_A,
	ID_B,
	ID_C,
	TARGET_X,
	TARGET_Y,
	entryData,
	protocolData,
	target,
} from "../support/builders.ts";
import { getEntry, saveEntry } from "../support/entries.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();

type Source = ProtocolData["sources"][number];

const names = async () => (await listSavedProtocols()).map((p) => p.name);

describe("saved protocols", () => {
	it("are the protocol records that aren't deleted, as the protocol data plus its id", async () => {
		await saveProtocol(ID_A, protocolData("Alpha"));
		expect(await listSavedProtocols()).toEqual([{ id: ID_A, ...protocolData("Alpha") }]);
	});

	it("exclude tombstones", async () => {
		await saveProtocol(ID_A, protocolData("Alpha"));
		await saveProtocol(ID_B, protocolData("Beta"));
		await deleteProtocol(ID_A);
		expect(await names()).toEqual(["Beta"]);
		expect(await db.protocols.get(ID_A)).toMatchObject({ deleted: true });
	});

	it("P-2: list the current protocol first, then the rest by name", async () => {
		await ensureStarter();
		await saveProtocol(ID_B, protocolData("Beta"));
		await saveProtocol(ID_A, protocolData("Alpha"));
		expect(await names()).toEqual(["Standard protocol", "Alpha", "Beta"]); // the starter is current by default
		await setCurrentProtocol(ID_B);
		expect(await names()).toEqual(["Beta", "Alpha", "Standard protocol"]);
	});

	it("getProtocol gives a saved protocol and undefined for a tombstone or an unknown id", async () => {
		await saveProtocol(ID_A, protocolData("Alpha"));
		expect(await getProtocol(ID_A)).toEqual({ id: ID_A, ...protocolData("Alpha") });
		expect(await getProtocol(ID_B)).toBeUndefined();
		await deleteProtocol(ID_A);
		expect(await getProtocol(ID_A)).toBeUndefined();
	});

	it("editing a saved protocol changes it in place", async () => {
		await saveProtocol(ID_A, protocolData("Alpha"));
		await saveProtocol(ID_A, { ...protocolData("Alpha 2"), description: "edited" });
		expect(await listSavedProtocols()).toEqual([
			{ id: ID_A, ...protocolData("Alpha 2"), description: "edited" },
		]);
		expect(await db.protocols.count()).toBe(1);
	});
});

describe("the current protocol", () => {
	it("setCurrentProtocol writes the settings record and queues it", async () => {
		await saveProtocol(ID_A, protocolData("Alpha"));
		await setCurrentProtocol(ID_A);
		const settings = await db.settings.get("settings");
		expect(settings).toMatchObject({
			id: "settings",
			deleted: false,
			data: { currentProtocolId: ID_A },
		});
		expect((await db.outbox.get("settings:settings"))?.hlc).toBe(settings?.hlc);
		expect((await getCurrentProtocol())?.id).toBe(ID_A);
	});

	it("A-5: falls back to the standard protocol when none is set", async () => {
		await saveProtocol("standard", protocolData("Standard protocol"));
		await saveProtocol(ID_A, protocolData("Alpha"));
		expect((await getCurrentProtocol())?.id).toBe("standard");
	});

	it("A-5: falls back to the standard protocol when the current one has been deleted", async () => {
		await saveProtocol("standard", protocolData("Standard protocol"));
		await saveProtocol(ID_A, protocolData("Alpha"));
		await setCurrentProtocol(ID_A);
		await db.protocols.update(ID_A, { deleted: true, data: undefined }); // as a pulled tombstone would leave it
		expect((await getCurrentProtocol())?.id).toBe("standard");
	});

	it("A-5: is undefined when nothing is saved", async () => {
		expect(await getCurrentProtocol()).toBeUndefined();
	});
});

describe("removing a protocol", () => {
	it("P-7: a protocol that isn't current: the settings stay as they are", async () => {
		await ensureStarter();
		await saveProtocol(ID_A, protocolData("Alpha"));
		const settings = await db.settings.get("settings");
		await deleteProtocol(ID_A);
		expect(await db.settings.get("settings")).toEqual(settings);
		expect((await getCurrentProtocol())?.id).toBe("standard");
	});

	it("P-7: the current protocol: switches to the first remaining one by name", async () => {
		await ensureStarter();
		await saveProtocol(ID_A, protocolData("Alpha"));
		await saveProtocol(ID_B, protocolData("Beta"));
		await setCurrentProtocol(ID_B);
		await deleteProtocol(ID_B);
		expect((await db.settings.get("settings"))?.data).toEqual({ currentProtocolId: ID_A });
		expect((await getCurrentProtocol())?.name).toBe("Alpha");
		expect((await db.outbox.get("settings:settings"))?.hlc).toBe(
			(await db.settings.get("settings"))?.hlc
		);
	});

	it("P-7: the starter protocol while it is current: switches to another saved protocol", async () => {
		await ensureStarter();
		await saveProtocol(ID_A, protocolData("Alpha"));
		await deleteProtocol("standard");
		expect((await db.settings.get("settings"))?.data).toEqual({ currentProtocolId: ID_A });
		expect(await names()).toEqual(["Alpha"]);
	});

	it("P-7: the last protocol: the starter protocol is written again and becomes current", async () => {
		await ensureStarter();
		const before = (await db.protocols.get("standard"))!;
		await deleteProtocol("standard");
		const after = (await db.protocols.get("standard"))!;
		expect(after.deleted).toBe(false);
		expect(after.data).toEqual(starterProtocol);
		expect(after.hlc > before.hlc).toBe(true);
		expect((await db.settings.get("settings"))?.data).toEqual({ currentProtocolId: "standard" });
		expect(await names()).toEqual(["Standard protocol"]);
	});

	it("P-7: the last protocol, when it isn't the starter: the starter comes back next to the tombstone", async () => {
		await saveProtocol(ID_A, protocolData("Alpha"));
		await setCurrentProtocol(ID_A);
		await deleteProtocol(ID_A);
		expect(await names()).toEqual(["Standard protocol"]);
		expect((await getCurrentProtocol())?.id).toBe("standard");
		expect(await db.protocols.get(ID_A)).toMatchObject({ deleted: true });
	});
});

describe("duplicating a protocol", () => {
	it("P-5: makes a new protocol with a new id, the name plus ' (copy)' and new target ids", async () => {
		const targets = [target(TARGET_X, "Arms"), target(TARGET_Y, "Legs")];
		await saveProtocol(ID_A, protocolData("Alpha", targets));
		const copyId = await duplicateProtocol(ID_A);
		expect(copyId).not.toBe(ID_A);
		expect(copyId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		const copy = (await getProtocol(copyId))!;
		expect(copy.name).toBe("Alpha (copy)");
		expect(copy.description).toBe("A protocol");
		// ADR 0033: each protocol's targets are its own; everything but the id is copied
		const ids = copy.targets.map((t) => t.id);
		expect(ids).not.toContain(TARGET_X);
		expect(ids).not.toContain(TARGET_Y);
		expect(new Set(ids).size).toBe(2);
		expect(copy.targets.map(({ id: _id, ...rest }) => rest)).toEqual(
			targets.map(({ id: _id, ...rest }) => rest)
		);
	});

	it("P-5: an entry logged on the copy's target isn't the original's, and the reverse", async () => {
		await saveProtocol(ID_A, protocolData("Alpha", [target(TARGET_X, "Arms")]));
		const copy = (await getProtocol(await duplicateProtocol(ID_A)))!;
		const copyTarget = copy.targets[0]!.id;
		await saveEntry("2026-12-04", copyTarget, entryData("2026-12-04", copyTarget));
		await saveEntry("2026-12-05", TARGET_X, entryData("2026-12-05", TARGET_X));

		expect(await getEntry("2026-12-04", TARGET_X)).toBeUndefined();
		expect(await getEntry("2026-12-05", copyTarget)).toBeUndefined();
		expect(await getEntry("2026-12-04", copyTarget)).toBeDefined();
	});

	it("P-5: a long name is cut to fit, and never at the middle of an emoji", async () => {
		const name = `${"a".repeat(92)}\u{1F600}${"b".repeat(6)}`; // 100 characters, the emoji across the cut at 93
		await saveProtocol(ID_A, protocolData(name));
		const copy = (await getProtocol(await duplicateProtocol(ID_A)))!;
		expect(copy.name).toBe(`${"a".repeat(92)} (copy)`);
	});

	it("P-5, P-14, P-22: copies the sources and the hidden flags with the targets", async () => {
		const sources = [{ id: ID_C, name: "Shared", author: "Sam", allowRepublish: false }];
		const targets = [target(TARGET_X, "Arms"), target(TARGET_Y, "Legs", { hidden: true })];
		await saveProtocol(ID_A, { ...protocolData("Alpha", targets), sources });
		const copy = (await getProtocol(await duplicateProtocol(ID_A)))!;
		expect(copy.sources).toEqual(sources);
		expect(copy.targets.map((t) => t.hidden)).toEqual([undefined, true]);
	});

	it("leaves the original alone and queues the copy", async () => {
		await saveProtocol(ID_A, protocolData("Alpha"));
		const original = await db.protocols.get(ID_A);
		const copyId = await duplicateProtocol(ID_A);
		expect(await db.protocols.get(ID_A)).toEqual(original);
		expect(await db.outbox.get(`protocol:${copyId}`)).toBeDefined();
		expect(ProtocolData.safeParse((await db.protocols.get(copyId))?.data).success).toBe(true);
	});
});

describe("imported target ids (P-13, ADR 0033)", () => {
	it("ADR 0033: uuidV5 matches RFC 9562's name-based test vector", async () => {
		// The DNS namespace and "www.example.com", as in RFC 9562's appendix A.4
		expect(await uuidV5("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "www.example.com")).toBe(
			"2ed6657d-e927-568b-95e1-2665a8aea6a2"
		);
	});

	it("ADR 0033: the namespace and the name format never change, or every import's history would split", async () => {
		// Computed independently: Python's uuid.uuid5(UUID(IMPORT_NAMESPACE), f"{ID_C}/{TARGET_X}")
		expect(await importedTargetId(ID_C, TARGET_X)).toBe("becf110f-3f06-54b2-a4f8-6f3f37d5ae10");
	});

	it("P-13: the same library copy gives the same ids on every device; another copy gives other ids", async () => {
		const id = await importedTargetId(ID_C, TARGET_X);
		expect(await importedTargetId(ID_C, TARGET_X)).toBe(id);
		expect(await importedTargetId(ID_B, TARGET_X)).not.toBe(id);
		expect(await importedTargetId(ID_C, TARGET_Y)).not.toBe(id);
	});

	it("P-13: two library copies that hold the same target ids are imported as separate targets", async () => {
		const copy = (id: string): PublicProtocol => ({
			...protocolData(`Copy ${id}`, [target(TARGET_X, "Arms")]),
			id,
			author: "Sam",
			publishedAt: "2026-12-01T10:00:00.000Z",
			allowRepublish: true,
		});
		await saveLibraryProtocol(copy(ID_B));
		await saveLibraryProtocol(copy(ID_C));
		const [b, c] = [(await getProtocol(ID_B))!, (await getProtocol(ID_C))!];
		expect(b.targets[0]!.id).not.toBe(c.targets[0]!.id);
	});
});

describe("saving a library protocol", () => {
	const published: PublicProtocol = {
		...protocolData("Shared", [target(TARGET_X, "Arms")]),
		id: ID_C,
		author: "Sam",
		publishedAt: "2026-12-01T10:00:00.000Z",
		allowRepublish: true,
	};
	const source = (n: number, overrides: Partial<Source> = {}): Source => ({
		id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
		name: `Source ${n}`,
		author: "Ann",
		allowRepublish: true,
		...overrides,
	});

	it("P-13: creates a protocol record with the library copy's id, so 'saved' means a record with that id exists", async () => {
		await saveLibraryProtocol(published);
		const record = (await db.protocols.get(ID_C))!;
		expect(record.deleted).toBe(false);
		expect(await getProtocol(ID_C)).toMatchObject({ id: ID_C, name: "Shared" });
		expect(await db.outbox.get(`protocol:${ID_C}`)).toBeDefined();
	});

	it("P-13: gives the targets new ids and stores only the protocol data (no id, author or publication time)", async () => {
		await saveLibraryProtocol(published);
		const data = (await db.protocols.get(ID_C))!.data!;
		expect(data.targets).toHaveLength(1);
		// ADR 0033: derived from the library copy's id and the published target's id, never the published id itself
		expect(data.targets[0]!.id).toBe(await importedTargetId(ID_C, TARGET_X));
		expect(data.targets[0]!.id).not.toBe(TARGET_X);
		expect(data.targets[0]).toMatchObject({ name: "Arms" });
		expect(Object.keys(data).sort()).toEqual(["description", "name", "sources", "targets"]);
		expect(ProtocolData.safeParse(data).success).toBe(true);
	});

	it("P-13: is the user's own protocol afterwards: editing changes it in place, saving it again adds no second record", async () => {
		await saveLibraryProtocol(published);
		await saveProtocol(ID_C, protocolData("Shared, edited", [target(TARGET_X, "Arms")]));
		await saveLibraryProtocol(published);
		expect(await db.protocols.where("id").equals(ID_C).count()).toBe(1);
		expect(await db.protocols.count()).toBe(1);
	});

	it("P-13: saving it again keeps the user's edits and hidden targets, and queues nothing", async () => {
		await saveLibraryProtocol(published);
		const edited = protocolData("Shared, edited", [{ ...target(TARGET_X, "Arms"), hidden: true }]);
		await saveProtocol(ID_C, edited);
		await db.outbox.clear();
		await saveLibraryProtocol(published);
		expect(await getProtocol(ID_C)).toMatchObject({
			name: "Shared, edited",
			targets: [{ hidden: true }],
		});
		expect(await db.outbox.count()).toBe(0);
	});

	it("P-12: Activate saves it if needed and makes it current, keeping the edits of one already saved", async () => {
		await activateLibraryProtocol(published);
		expect(await getCurrentProtocol()).toMatchObject({ id: ID_C, name: "Shared" });

		await saveProtocol(ID_C, protocolData("Shared, edited", [target(TARGET_X, "Arms")]));
		await setCurrentProtocol(ID_A);
		await activateLibraryProtocol(published);
		expect(await getCurrentProtocol()).toMatchObject({ id: ID_C, name: "Shared, edited" });
	});

	it("P-12: #212: when Activate can't make it current, it isn't saved either", async () => {
		const fail = () => {
			throw new Error("disk full");
		};
		db.settings.hook("creating", fail);
		try {
			await expect(activateLibraryProtocol(published)).rejects.toThrow("disk full");
		} finally {
			db.settings.hook("creating").unsubscribe(fail);
		}
		expect(await getProtocol(ID_C)).toBeUndefined();
		expect(await db.outbox.count()).toBe(0);
	});

	it("P-13: saving it again after deleting it saves it anew", async () => {
		await saveLibraryProtocol(published);
		await deleteProtocol(ID_C);
		expect(await getProtocol(ID_C)).toBeUndefined();
		await saveLibraryProtocol(published);
		expect(await getProtocol(ID_C)).toMatchObject({ id: ID_C, name: "Shared" });
	});

	it("P-13, P-21: re-importing a library protocol deleted with its data kept brings its entries back", async () => {
		await saveLibraryProtocol(published);
		const targetId = (await getProtocol(ID_C))!.targets[0]!.id;
		await saveEntry("2026-12-04", targetId, entryData("2026-12-04", targetId));
		await deleteProtocol(ID_C); // keep data: the target is archived
		await saveLibraryProtocol(published);

		expect((await getProtocol(ID_C))!.targets[0]!.id).toBe(targetId);
		expect(await getEntry("2026-12-04", targetId)).toBeDefined();
	});

	it("P-14: the new protocol's only source is the copy, with its id, name, author and republish permission", async () => {
		await saveLibraryProtocol(published);
		expect((await getProtocol(ID_C))?.sources).toEqual([
			{ id: ID_C, name: "Shared", author: "Sam", allowRepublish: true },
		]);
		await saveLibraryProtocol({ ...published, id: ID_B, allowRepublish: false });
		expect((await getProtocol(ID_B))?.sources).toEqual([
			{ id: ID_B, name: "Shared", author: "Sam", allowRepublish: false },
		]);
	});

	it("P-14: a copy that was itself imported keeps its sources, and the copy goes at the end", async () => {
		const own = [source(1), source(2, { allowRepublish: true })];
		await saveLibraryProtocol({ ...published, sources: own });
		expect((await getProtocol(ID_C))?.sources).toEqual([
			...own,
			{ id: ID_C, name: "Shared", author: "Sam", allowRepublish: true },
		]);
	});

	it("P-14: past 20 sources the oldest after the first goes, so the original and the 19 newest stay", async () => {
		const own = Array.from({ length: 20 }, (_, i) => source(i + 1)); // 20 sources: the copy makes 21
		await saveLibraryProtocol({ ...published, sources: own });
		const { sources } = (await getProtocol(ID_C))!;
		expect(sources).toHaveLength(20);
		expect(sources[0]).toEqual(own[0]); // the original stays
		expect(sources.slice(1, 19)).toEqual(own.slice(2)); // the second one went; 3 to 20 stay
		expect(sources[19]).toEqual({ id: ID_C, name: "Shared", author: "Sam", allowRepublish: true });
		expect(ProtocolData.safeParse((await db.protocols.get(ID_C))!.data).success).toBe(true);
	});

	it("P-14: at exactly 20 sources after the import nothing is dropped", async () => {
		const own = Array.from({ length: 19 }, (_, i) => source(i + 1));
		await saveLibraryProtocol({ ...published, sources: own });
		const { sources } = (await getProtocol(ID_C))!;
		expect(sources).toHaveLength(20);
		expect(sources.slice(0, 19)).toEqual(own);
	});

	it("P-22: the saved copy has no hidden targets", async () => {
		const stray = { ...target(TARGET_Y, "Legs"), hidden: true } as never;
		await saveLibraryProtocol({ ...published, targets: [target(TARGET_X, "Arms"), stray] });
		const targets = (await getProtocol(ID_C))!.targets;
		expect(targets.map((t) => t.name)).toEqual(["Arms", "Legs"]);
		expect(targets.some((t) => "hidden" in t)).toBe(false);
	});
});
