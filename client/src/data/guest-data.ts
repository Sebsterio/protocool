// A guest's data joins an account (#423). Most of it merges like any other: the latest change of a record wins (ADR
// 0020). These can't, because the device and the account can use the same ids for what isn't the same thing:
//   - A protocol that both have: the starter, or the same one from the library. The account keeps its own. The guest's
//     becomes a protocol of its own when they have changed it, or when entries of theirs wouldn't show without it.
//   - A target that both have, also an archived one. The guest's entries join the account's target only when they mean
//     the same there (`fits`).
//   - Deletions. They were about the data of the side that made them, and the other's under the same id isn't theirs.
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

type Part = Target["levels"][number] | Target["metrics"][number];

/** Whether the level or metric with this id is in both lists, and is called the same. */
function isSamePart(id: string, from: readonly Part[], to: readonly Part[]): boolean {
	const [a, b] = [from, to].map((parts) => parts.find((part) => part.id === id));
	const typeOf = (part: Part) => ("type" in part ? part.type : undefined);
	return !!a && !!b && a.label.trim() === b.label.trim() && typeOf(a) === typeOf(b);
}

/**
 * Whether the entries of one target show, and mean the same, on another version of it. The ids alone don't tell: a target,
 * a metric or a level keeps its id when it is renamed.
 */
function fits(entries: EntryData[], from: Target, to: Target | undefined): boolean {
	if (entries.length === 0) return true;
	if (!to || to.name.trim() !== from.name.trim() || (to.hidden && !from.hidden)) return false;
	const levels = new Set(entries.flatMap(({ level }) => level?.levelId ?? []));
	const metrics = new Set(
		entries.flatMap(({ details }) => details.flatMap(({ values }) => Object.keys(values)))
	);
	// What the target didn't show before can't get lost, but mustn't come back as something else either
	const isKept = (id: string, mine: readonly Part[], theirs: readonly Part[]) =>
		![...mine, ...theirs].some((part) => part.id === id) || isSamePart(id, mine, theirs);
	return (
		[...levels].every((id) => isKept(id, from.levels, to.levels)) &&
		[...metrics].every((id) => isKept(id, from.metrics, to.metrics))
	);
}

/** What the account has, by id. A target that is in use counts before an archived one; undefined data is a deletion. */
function indexOf(account: PulledChange[]) {
	const protocols = new Map<string, { data?: ProtocolData; isDefault: boolean }>();
	const archived = new Map<string, Target | undefined>();
	const entries = new Map<string, EntryData>();
	let hasSettings = false;
	// By revision, so a record that changed between two pages counts as it is on the later one
	for (const change of account) {
		const { id } = change;
		if (change.type === "protocol")
			protocols.set(id, {
				data: change.deleted ? undefined : change.data,
				isDefault: parseHlc(change.hlc).wall === 0,
			});
		else if (change.type === "archivedTarget")
			archived.set(id, change.deleted ? undefined : change.data.target);
		else if (change.type === "settings") hasSettings = !change.deleted;
		else if (change.deleted) entries.delete(id);
		else entries.set(id, change.data);
	}
	const targets = new Map(archived);
	for (const { data } of protocols.values())
		for (const target of data?.targets ?? []) targets.set(target.id, target);
	return { protocols, targets, entries: [...entries.values()], hasSettings };
}

const entriesOf = async (database: AppDatabase, targetId: string): Promise<EntryData[]> =>
	(await database.entries.where("targetId").equals(targetId).toArray()).flatMap(({ data }) =>
		data ? [data] : []
	);

/** Moves entries to a new target, all of a target's at once, so that its history stays in one piece. */
async function moveEntries(database: AppDatabase, entries: EntryData[], targetId: string) {
	for (const entry of entries) {
		await putEntry(database, entry.date, targetId, { ...entry, targetId });
		await forget(database, "entry", `${entry.date}:${entry.targetId}`);
	}
}

/**
 * Makes the guest's data ready to merge with `account`, everything the account has. Inside a transaction over all
 * tables, before any of the account's data is stored, and with the clock past all of the account's stamps.
 */
export async function settleGuestDataIn(database: AppDatabase, account: PulledChange[]) {
	for (const type of ["protocol", "entry", "archivedTarget"] as const)
		for (const { id } of await database.recordTables[type].filter((r) => r.deleted).toArray())
			await forget(database, type, id);

	const { protocols, targets, entries, hasSettings } = indexOf(account);
	/** The guest's targets in use. One can be archived too: the starter that comes back has the ids of the deleted one. */
	const inUse = new Set(
		(await database.protocols.toArray()).flatMap(
			({ data }) => data?.targets.map(({ id }) => id) ?? []
		)
	);
	/** The protocols that the account keeps as they are, and the guest's copy of each, if there is one. */
	const settled = new Map<string, { id: string; name: string } | undefined>();
	for (const [id, { data: accounts, isDefault }] of protocols) {
		const guests = await database.protocols.get(id);
		if (guests?.data) {
			const { data } = guests;
			const isUntouchedStarter =
				id === STARTER_PROTOCOL_ID &&
				(parseHlc(guests.hlc).wall === 0 || isSame(data, ProtocolData.parse(starterProtocol)));
			// Nobody has edited the account's, and its entries fit the guest's version: one is enough
			const canReplace = () =>
				!!accounts &&
				accounts.targets.every((target) =>
					fits(
						entries.filter(({ targetId }) => targetId === target.id),
						target,
						data.targets.find((t) => t.id === target.id)
					)
				);
			if (isDefault && !isUntouchedStarter && canReplace()) {
				// Its targets won't be in the account any more
				for (const target of accounts?.targets ?? []) targets.delete(target.id);
				continue;
			}

			const moving = new Map<string, EntryData[]>();
			for (const target of data.targets) {
				const own = await entriesOf(database, target.id);
				const theirs = accounts?.targets.find((t) => t.id === target.id);
				if (!fits(own, target, theirs)) moving.set(target.id, own);
			}
			const isDifferent = !isUntouchedStarter && !(accounts && isSame(data, accounts));
			settled.set(
				id,
				isDifferent || moving.size > 0
					? await keepAsOwnIn(database, data, accounts?.name, moving)
					: undefined
			);
			await forget(database, "protocol", id);
		} else settled.set(id, undefined);
	}

	for (const { id, data } of await database.archivedTargets.toArray()) {
		if (!data) continue;
		const { target } = data;
		// It goes with the copy of its protocol
		const copy = settled.get(data.protocolId);
		const from = copy ? { protocolId: copy.id, protocolName: copy.name } : {};
		if (!targets.has(id)) {
			if (copy) await putArchivedTarget(database, id, { ...data, ...from });
			continue;
		}
		const own = await entriesOf(database, id);
		if (!inUse.has(id) && !fits(own, target, targets.get(id))) {
			const newId = crypto.randomUUID();
			await putArchivedTarget(database, newId, {
				...data,
				...from,
				target: { ...target, id: newId },
			});
			await moveEntries(database, own, newId);
		}
		await forget(database, "archivedTarget", id);
	}

	// The account's deletions were about its own entries: a newer stamp keeps the guest's
	for (const { type, id, deleted } of account) {
		if (type !== "entry" || !deleted) continue;
		const own = (await database.entries.get(id))?.data;
		if (own) await putEntry(database, own.date, own.targetId, own);
	}

	// The guest's choice meant their version of it: the account keeps its own choice
	const current = (await database.settings.get("settings"))?.data?.currentProtocolId;
	if (hasSettings && current && settled.has(current))
		await forget(database, "settings", "settings");
}

/** Saves the guest's version as a protocol with new target ids, and moves these entries, by target, to it. */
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
		await moveEntries(database, moving.get(target.id) ?? [], targetId);
	}
	await putProtocol(database, id, { ...guests, name, targets });
	return { id, name };
}
