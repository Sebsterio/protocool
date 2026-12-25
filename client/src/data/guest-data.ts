// A guest's data joins an account (#423). Most of it merges like any other: the latest change of a record wins (ADR
// 0020). Two things can't, because the device and the account have the same ids for what isn't the same thing:
//   - The starter protocol. The account keeps its own, and the guest's becomes a protocol of its own when they have
//     changed it, or when entries of theirs wouldn't show without it.
//   - A guest's deletions. They were about the guest's data, and the account's under the same id isn't theirs to delete.
// To know what the account has, the first sync reads all of it before it sends or stores anything (`isJoining`).
import {
	DATA_LIMITS,
	type EntryData,
	ProtocolData,
	type PulledChange,
	parseHlc,
} from "@app/shared";

import { truncate } from "@/utils/text";

import { db, outboxKey } from "./db.ts";
import type { AppDatabase, RecordType } from "./db.ts";
import { getMeta } from "./meta.ts";
import type { Target } from "./protocol-targets.ts";
import { STARTER_PROTOCOL_ID, starterProtocol } from "./starter-protocol.ts";
import { putArchivedTarget, putEntry, putProtocol } from "./write.ts";

const GUEST_SUFFIX = " (guest)";

/** Whether the device's data is still a guest's that joins an account, and has to meet the account's first. */
export const isJoining = async (database: AppDatabase = db): Promise<boolean> =>
	(await getMeta("isJoining", database)) === true;

/** Removes a record that was never sent, so it needs no tombstone. */
async function forget(database: AppDatabase, type: RecordType, id: string) {
	await database.recordTables[type].delete(id);
	await database.outbox.delete(outboxKey(type, id));
}

const isSame = (a: ProtocolData, b: ProtocolData) => JSON.stringify(a) === JSON.stringify(b);

/** Whether an entry shows in full on this target: a line's value shows only with its metric. */
const fits = (entry: EntryData, target: Target | undefined): boolean => {
	if (!target) return false;
	const metrics = new Set(target.metrics.map(({ id }) => id));
	return entry.details.every(({ values }) => Object.keys(values).every((id) => metrics.has(id)));
};

/** Whether the protocol has every target of the other one, with its metrics: the other's entries show in it too. */
const covers = (protocol: ProtocolData, other: ProtocolData): boolean => {
	const targets = new Map(protocol.targets.map((target) => [target.id, target]));
	return other.targets.every((target) => {
		const metrics = targets.get(target.id)?.metrics;
		return (
			!!metrics && target.metrics.every(({ id }) => metrics.some((metric) => metric.id === id))
		);
	});
};

/**
 * Makes the guest's data ready to merge with `account`, everything the account has. Inside a transaction over all
 * tables, before any of the account's data is stored.
 */
export async function settleGuestDataIn(database: AppDatabase, account: PulledChange[]) {
	for (const type of ["protocol", "entry", "archivedTarget"] as const)
		for (const { id } of await database.recordTables[type].filter((r) => r.deleted).toArray())
			await forget(database, type, id);

	// Without a starter of the account's, the guest's is the only one and joins like any other record
	const accounts = account.findLast(
		(change) => change.type === "protocol" && change.id === STARTER_PROTOCOL_ID
	);
	if (accounts?.type !== "protocol") return;
	const accountsData = accounts.deleted ? undefined : accounts.data;
	const targets = new Map(accountsData?.targets.map((target) => [target.id, target]));

	// What the guest archived is in use in the account
	for (const { id, data } of await database.archivedTargets.toArray())
		if (data?.protocolId === STARTER_PROTOCOL_ID && targets.has(id))
			await forget(database, "archivedTarget", id);

	const guests = (await database.protocols.get(STARTER_PROTOCOL_ID))?.data;
	if (guests) {
		const isEdited = !isSame(guests, ProtocolData.parse(starterProtocol));
		const isAccountsUntouched = parseHlc(accounts.hlc).wall === 0;
		// Nobody has edited the account's, and nothing of it is missing in the guest's: one is enough
		if (isEdited && isAccountsUntouched && accountsData && covers(guests, accountsData)) return;

		const moving = new Map<string, EntryData[]>();
		for (const { id } of guests.targets) {
			const rows = await database.entries.where("targetId").equals(id).toArray();
			const entries = rows.flatMap(({ data }) => (data ? [data] : []));
			// All of a target's entries, so that its history stays in one piece
			if (!entries.every((entry) => fits(entry, targets.get(id)))) moving.set(id, entries);
		}
		const isDifferent = isEdited && !(accountsData && isSame(guests, accountsData));
		if (isDifferent || moving.size > 0)
			await keepAsOwnIn(database, guests, accountsData?.name, moving);
		await forget(database, "protocol", STARTER_PROTOCOL_ID);
	}

	// "The starter" meant the guest's: the account keeps its own choice
	const settings = await database.settings.get("settings");
	const hasSettings = account.some(({ type, deleted }) => type === "settings" && !deleted);
	if (hasSettings && settings?.data?.currentProtocolId === STARTER_PROTOCOL_ID)
		await forget(database, "settings", "settings");
}

/** Saves the guest's starter as a protocol with new target ids, and moves these entries, by target, to it. */
async function keepAsOwnIn(
	database: AppDatabase,
	guests: ProtocolData,
	accountsName: string | undefined,
	moving: ReadonlyMap<string, EntryData[]>
) {
	const id = crypto.randomUUID();
	const name =
		guests.name.trim() === accountsName?.trim()
			? truncate(guests.name, DATA_LIMITS.protocolName - GUEST_SUFFIX.length) + GUEST_SUFFIX
			: guests.name;
	const targets: Target[] = [];
	for (const target of guests.targets) {
		const targetId = crypto.randomUUID();
		targets.push({ ...target, id: targetId });
		for (const entry of moving.get(target.id) ?? []) {
			await putEntry(database, entry.date, targetId, { ...entry, targetId });
			await forget(database, "entry", `${entry.date}:${target.id}`);
		}
	}
	await putProtocol(database, id, { ...guests, name, targets });

	for (const { id: targetId, data } of await database.archivedTargets.toArray())
		if (data?.protocolId === STARTER_PROTOCOL_ID)
			await putArchivedTarget(database, targetId, { ...data, protocolId: id, protocolName: name });
}
