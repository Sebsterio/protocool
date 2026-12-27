// The local database (ADR 0022): one Dexie database per browser profile. Records are the wire records of the sync
// protocol (ADR 0020/0021) plus the stamp of their last change; only `src/data/` touches it (ADR 0034).
import type { ArchivedTargetData, EntryData, Hlc, ProtocolData, SettingsData } from "@app/shared";
import Dexie from "dexie";
import type { Table } from "dexie";

export const DB_NAME = "protocool";

/**
 * A record and the stamp of its last change. A deleted record stays as a tombstone (`deleted: true`, no data), so an
 * older change pulled later can't bring it back.
 */
interface StoredRecord<Data = unknown> {
	id: string;
	hlc: Hlc;
	deleted: boolean;
	data?: Data;
	/**
	 * The stamp this device gave this version, when the server stored it under an earlier one (`hlc`): this device's clock
	 * is fast (ADR 0020). Whoever compares versions compares this one, so the app's own write isn't seen as a change (M-24).
	 */
	stampedAs?: Hlc;
	/**
	 * The server has answered for this version, and if its record is still to come, it has a revision after this one: that
	 * record replaces this version, also with an earlier stamp (#135). Every write and every pulled version clears it.
	 */
	answeredAfter?: number;
}

export type ProtocolRecord = StoredRecord<ProtocolData>;
/** `date` and `targetId` repeat the two halves of the id (`<date>:<targetId>`) so they can be indexed. */
export interface EntryRecord extends StoredRecord<EntryData> {
	date: string;
	targetId: string;
}
export interface SettingsRecord extends StoredRecord<SettingsData> {
	id: "settings";
}

/** A target whose entries were kept when it left its protocol (ADR 0039). Its id is the target's. */
export type ArchivedTargetRecord = StoredRecord<ArchivedTargetData>;

/** A row of any record table, for code that treats them alike. */
export type AnyRecord = StoredRecord & { date?: string; targetId?: string };

export type RecordType = "protocol" | "entry" | "settings" | "archivedTarget";

/** The latest pending change of one record. The record itself holds the data, so the outbox holds no copy. */
export interface OutboxEntry {
	key: string; // `${type}:${id}`
	type: RecordType;
	id: string;
	hlc: Hlc;
	/**
	 * 1 when the server refused this change (a 400 naming it). Push skips it, it still counts as unsent, and a new
	 * write to the record replaces the row, which clears the mark. Cleared on every app start for one more try. A number,
	 * because IndexedDB can't index booleans; a `true` from before version 5 counts as no mark, so it gets another try.
	 */
	rejected?: 1;
}

/** What `meta` holds: the device's node id, the data's generation, the last stamp, the sync cursor, the mode and a one-time flag. */
export interface MetaValues {
	/** The end of this device's stamps. It changes when the clock is set back (`setClockBack`). */
	node: string;
	/** Names this copy of the data (`device.ts`). Absent as long as it is the same as `node`. */
	generation: string;
	clock: Hlc;
	cursor: number;
	/** The server's data that `cursor` belongs to (`SyncResponse.epoch`); absent until a server has named it. */
	epoch: string;
	mode: "guest" | "account";
	/** The account whose data this device holds (set when joining an account; absent for a guest device). */
	accountId: string;
	persistAsked: boolean;
	welcomeEnded: boolean;
	firstSyncComplete: boolean;
	/** A guest's data has joined the account and hasn't met the account's own yet (guest-data.ts). */
	isJoining: boolean;
}
export type MetaKey = keyof MetaValues;
interface MetaRow {
	key: MetaKey;
	value: MetaValues[MetaKey];
}

export const outboxKey = (type: RecordType, id: string) => `${type}:${id}`;

export class AppDatabase extends Dexie {
	protocols!: Table<ProtocolRecord, string>;
	entries!: Table<EntryRecord, string>;
	settings!: Table<SettingsRecord, string>;
	archivedTargets!: Table<ArchivedTargetRecord, string>;
	outbox!: Table<OutboxEntry, string>;
	meta!: Table<MetaRow, MetaKey>;
	/** The generation of the data this tab's UI shows (`device.ts`). */
	heldGeneration?: string;
	/** The generation this tab made by emptying the database (`device.ts`). */
	madeGeneration?: string;

	constructor(name: string) {
		super(name);
		this.version(1).stores({
			programs: "id",
			logEntries: "id, date, fieldId, [fieldId+date]",
			settings: "id",
			outbox: "key",
			meta: "key",
		});
		// Version 2 (ADR 0032, "Storage: no migration"): the tables are renamed (#159) and the device starts as a fresh
		// install, so nothing is carried over. `meta` keeps `node` and `clock`, so this device's stamps keep increasing.
		this.version(2)
			.stores({
				programs: null,
				logEntries: null,
				protocols: "id",
				entries: "id, date, targetId, [targetId+date]",
				settings: "id",
				outbox: "key",
				meta: "key",
			})
			.upgrade(async (tx) => {
				await tx.table("settings").clear();
				await tx.table("outbox").clear();
				await tx.table("meta").where("key").noneOf(["node", "clock"]).delete();
			});
		// Version 3 (ADR 0032): the shapes of entries, protocols and settings change (#161), so again nothing is carried
		// over. The stores stay as version 2 declared them; `meta` keeps `node` and `clock`.
		this.version(3).upgrade(async (tx) => {
			await tx.table("protocols").clear();
			await tx.table("entries").clear();
			await tx.table("settings").clear();
			await tx.table("outbox").clear();
			await tx.table("meta").where("key").noneOf(["node", "clock"]).delete();
		});
		// Version 4 (ADR 0039): a new table. From here on, an upgrade keeps the data. A tab that is still on the version
		// before it goes on with the upgraded database (A-17: Dexie closes its connection and opens a new one), so a later
		// version has to leave the tables in a state that this one can use. Such a tab can also empty the device (log out),
		// and leaves the rows of tables it doesn't know, which the next account would take over and upload. So the next
		// version that adds a table needs a mark in `meta`, which every version clears: without it, those tables are
		// emptied before anything is written or joined to an account. Not done for this version: no users before v1.
		this.version(4).stores({ archivedTargets: "id" });
		// Version 5 (#423): an index on the refused changes, so that counting them doesn't read the whole outbox
		this.version(5).stores({ outbox: "key, rejected" });
	}

	/**
	 * Every table: the scope of a write transaction. A stamp reads and writes `meta`, so each write includes it.
	 */
	get allTables(): Table[] {
		return [
			this.protocols,
			this.entries,
			this.settings,
			this.archivedTargets,
			this.outbox,
			this.meta,
		];
	}

	/**
	 * The record tables by record type, for code that treats them alike (sync, `enqueueAll`). The cast hides the
	 * differing `data` and row types; callers only read `id`, `hlc` and `deleted` or write rows they built per type.
	 */
	get recordTables(): Record<RecordType, Table<AnyRecord, string>> {
		// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the tables differ in row and `data` types; no common table type exists
		return {
			protocol: this.protocols,
			entry: this.entries,
			settings: this.settings,
			archivedTarget: this.archivedTargets,
		} as unknown as Record<RecordType, Table<AnyRecord, string>>;
	}
}

/** The shared instance of this tab. Tests open a second instance on the same database with `openDatabase`. */
export const db = new AppDatabase(DB_NAME);
export const openDatabase = (name: string = DB_NAME) => new AppDatabase(name);
