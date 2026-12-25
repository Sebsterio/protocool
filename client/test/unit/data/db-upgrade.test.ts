// ADR 0032, "Storage: no migration": the Dexie upgrades to version 2 and 3 empty every table, `meta` included, except `meta`'s `node`
// and `clock`, so this device's stamps keep increasing. Version 2 also deletes the old tables (`programs`,
// `logEntries`), and #161 keeps that declaration, so a version-1 device that skips version 2 still loses them (version 3
// empties the tables again). The device then starts as a fresh install. (An ADR rule, so the titles carry no spec ID.)
import { openDatabase } from "@/data/db.ts";
import { countRejected } from "@/data/meta.ts";
import Dexie from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";

const names: string[] = [];
let counter = 0;
const uniqueName = () => {
	const name = `db-upgrade-${Date.now()}-${counter++}`;
	names.push(name);
	return name;
};

afterEach(async () => {
	for (const name of names.splice(0)) await Dexie.delete(name);
});

const NODE = "0123456789abcdef";
const CLOCK = `000001780000000:00007:${NODE}`;

describe("the Dexie upgrades", () => {
	it("ADR 0032: upgrading from version 1 (through 2 to 5) deletes the old tables and keeps only meta's node and clock", async () => {
		const name = uniqueName();

		// Version 1, declared exactly as db.ts did before the rename.
		const v1 = new Dexie(name);
		v1.version(1).stores({
			programs: "id",
			logEntries: "id, date, fieldId, [fieldId+date]",
			settings: "id",
			outbox: "key",
			meta: "key",
		});
		await v1.open();
		await v1.table("programs").put({ id: "p1", hlc: CLOCK, deleted: false, data: {} });
		await v1.table("logEntries").put({
			id: "2026-12-01:f1",
			date: "2026-12-01",
			fieldId: "f1",
			hlc: CLOCK,
			deleted: false,
		});
		await v1.table("settings").put({ id: "settings", hlc: CLOCK, deleted: false, data: {} });
		await v1.table("outbox").put({ key: "program:p1", type: "program", id: "p1", hlc: CLOCK });
		await v1.table("meta").bulkPut([
			{ key: "node", value: NODE },
			{ key: "clock", value: CLOCK },
			{ key: "cursor", value: 42 },
			{ key: "mode", value: "local" },
			{ key: "accountId", value: "account-1" },
			{ key: "persistAsked", value: true },
		]);
		v1.close();

		const upgraded = openDatabase(name);
		try {
			await upgraded.open();

			expect(upgraded.verno).toBe(5);
			expect(upgraded.tables.map((t) => t.name).sort()).toEqual([
				"archivedTargets",
				"entries",
				"meta",
				"outbox",
				"protocols",
				"settings",
			]);
			expect(upgraded.tables.map((t) => t.name)).not.toContain("programs");
			expect(upgraded.tables.map((t) => t.name)).not.toContain("logEntries");
			// The object stores themselves, not only Dexie's declaration.
			const stores = [...upgraded.backendDB().objectStoreNames];
			expect(stores).not.toContain("programs");
			expect(stores).not.toContain("logEntries");

			expect(await upgraded.protocols.toArray()).toEqual([]);
			expect(await upgraded.entries.toArray()).toEqual([]);
			expect(await upgraded.settings.toArray()).toEqual([]);
			expect(await upgraded.outbox.toArray()).toEqual([]);

			const meta = await upgraded.meta.toArray();
			expect(meta.sort((a, b) => a.key.localeCompare(b.key))).toEqual([
				{ key: "clock", value: CLOCK },
				{ key: "node", value: NODE },
			]);
		} finally {
			upgraded.close();
		}
	});

	it("ADR 0032: upgrading from version 2 (through 3 to 5) empties every table and keeps only meta's node and clock", async () => {
		const name = uniqueName();

		// Version 2, declared exactly as db.ts did for #159.
		const v2 = new Dexie(name);
		v2.version(2).stores({
			protocols: "id",
			entries: "id, date, targetId, [targetId+date]",
			settings: "id",
			outbox: "key",
			meta: "key",
		});
		await v2.open();
		await v2.table("protocols").put({ id: "p1", hlc: CLOCK, deleted: false, data: {} });
		await v2.table("entries").put({
			id: "2026-12-01:t1",
			date: "2026-12-01",
			targetId: "t1",
			hlc: CLOCK,
			deleted: false,
			data: {},
		});
		await v2.table("settings").put({ id: "settings", hlc: CLOCK, deleted: false, data: {} });
		await v2
			.table("outbox")
			.put({ key: "entry:2026-12-01:t1", type: "entry", id: "2026-12-01:t1", hlc: CLOCK });
		await v2.table("meta").bulkPut([
			{ key: "node", value: NODE },
			{ key: "clock", value: CLOCK },
			{ key: "cursor", value: 42 },
			{ key: "mode", value: "guest" },
			{ key: "accountId", value: "account-1" },
			{ key: "persistAsked", value: true },
		]);
		v2.close();

		const upgraded = openDatabase(name);
		try {
			await upgraded.open();

			expect(upgraded.verno).toBe(5);
			expect(await upgraded.protocols.toArray()).toEqual([]);
			expect(await upgraded.entries.toArray()).toEqual([]);
			expect(await upgraded.settings.toArray()).toEqual([]);
			expect(await upgraded.outbox.toArray()).toEqual([]);
			const meta = await upgraded.meta.toArray();
			expect(meta.sort((a, b) => a.key.localeCompare(b.key))).toEqual([
				{ key: "clock", value: CLOCK },
				{ key: "node", value: NODE },
			]);
			// The stores and indexes of version 2 are kept
			expect(upgraded.entries.schema.indexes.map((i) => i.name).sort()).toEqual([
				"[targetId+date]",
				"date",
				"targetId",
			]);
		} finally {
			upgraded.close();
		}
	});

	it("ADR 0039: upgrading from version 3 adds the archived targets and keeps all data", async () => {
		const name = uniqueName();
		const v3 = new Dexie(name);
		v3.version(3).stores({
			protocols: "id",
			entries: "id, date, targetId, [targetId+date]",
			settings: "id",
			outbox: "key",
			meta: "key",
		});
		await v3.open();
		const rows = {
			protocols: { id: "p1", hlc: CLOCK, deleted: false, data: { name: "Mine" } },
			entries: { id: "2026-12-01:t1", date: "2026-12-01", targetId: "t1", hlc: CLOCK },
			settings: { id: "settings", hlc: CLOCK, deleted: false, data: {} },
			outbox: { key: "protocol:p1", type: "protocol", id: "p1", hlc: CLOCK },
			meta: { key: "cursor", value: 42 },
		};
		for (const [table, row] of Object.entries(rows)) await v3.table(table).put(row);
		v3.close();

		const upgraded = openDatabase(name);
		try {
			await upgraded.open();
			expect(upgraded.verno).toBe(5);
			for (const [table, row] of Object.entries(rows))
				expect(await upgraded.table(table).toArray()).toEqual([row]);
			expect(await upgraded.archivedTargets.toArray()).toEqual([]);
		} finally {
			upgraded.close();
		}
	});

	it("#423: upgrading from version 4 keeps the unsent changes, and refused ones get another try", async () => {
		const name = uniqueName();
		const v4 = new Dexie(name);
		v4.version(4).stores({ outbox: "key", meta: "key" });
		await v4.open();
		const row = { type: "protocol", id: "p1", hlc: CLOCK };
		const rows = [
			{ ...row, key: "protocol:p1" },
			{ ...row, key: "protocol:p2", rejected: true },
		];
		await v4.table("outbox").bulkPut(rows);
		v4.close();

		const upgraded = openDatabase(name);
		try {
			await upgraded.open();
			expect(await upgraded.outbox.toArray()).toEqual(rows);
			expect(await countRejected(upgraded)).toBe(0);
			await upgraded.outbox.update("protocol:p2", { rejected: 1 });
			expect(await countRejected(upgraded)).toBe(1);
		} finally {
			upgraded.close();
		}
	});

	it("A-17: a tab on this version lets a newer one upgrade the database, and goes on reading and writing", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const name = uniqueName();
		const old = openDatabase(name);
		const later = new Dexie(name);
		try {
			await old.table("meta").put({ key: "cursor", value: 1 });
			later.version(6).stores({
				protocols: "id",
				entries: "id, date, targetId, [targetId+date]",
				settings: "id",
				outbox: "key",
				meta: "key",
				archivedTargets: "id",
				added: "id",
			});
			await later.open();
			expect(warn).toHaveBeenCalledWith(expect.stringContaining("Closing db now"));

			await old.table("meta").put({ key: "cursor", value: 2 });
			expect(await later.table("meta").get("cursor")).toEqual({ key: "cursor", value: 2 });
			await later.table("meta").put({ key: "cursor", value: 3 });
			expect(await old.table("meta").get("cursor")).toEqual({ key: "cursor", value: 3 });
		} finally {
			old.close();
			later.close();
			warn.mockRestore();
		}
	});

	it("ADR 0032, ADR 0039: a fresh database is at version 5 with the new tables and entry indexes", async () => {
		const name = uniqueName();
		const fresh = openDatabase(name);
		try {
			await fresh.open();

			expect(fresh.verno).toBe(5);
			expect(fresh.tables.map((t) => t.name).sort()).toEqual([
				"archivedTargets",
				"entries",
				"meta",
				"outbox",
				"protocols",
				"settings",
			]);

			const { schema } = fresh.entries;
			expect(schema.primKey.name).toBe("id");
			expect(schema.indexes.map((i) => i.name).sort()).toEqual([
				"[targetId+date]",
				"date",
				"targetId",
			]);
		} finally {
			fresh.close();
		}
	});
});
