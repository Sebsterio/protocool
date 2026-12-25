// The starter protocol has the same id on every device, so a guest's edited one and the account's own would replace each
// other when the guest logs in. Both are kept: the account's stays the starter, and the guest's becomes a protocol of its
// own (#423). For that, the first sync after the log-in pulls before it pushes (`hasGuestStarter`).
import { DATA_LIMITS, parseHlc } from "@app/shared";
import type { EntryData, ProtocolData, PulledChange } from "@app/shared";

import { truncate } from "@/utils/text";

import { db, outboxKey } from "./db.ts";
import type { AppDatabase, ProtocolRecord } from "./db.ts";
import { getMeta, setMeta } from "./meta.ts";
import type { Target } from "./protocol-targets.ts";
import { STARTER_PROTOCOL_ID } from "./starter-protocol.ts";
import { putEntry, putProtocol } from "./write.ts";

const GUEST_SUFFIX = " (guest)";

/** Whether a starter is as the app wrote it: any edit gives it a stamp with a time (`stampFor` in write.ts). */
const isUntouched = ({ hlc }: Pick<ProtocolRecord, "hlc">) => parseHlc(hlc).wall === 0;

/** Notes, as a guest's data joins an account, whether they have edited or deleted the starter. Inside a transaction. */
export async function noteGuestStarterIn(database: AppDatabase) {
	const starter = await database.protocols.get(STARTER_PROTOCOL_ID);
	await setMeta("hasGuestStarter", !!starter && !isUntouched(starter), database);
}

/** Whether nothing may be pushed yet, because the account's own starter isn't known. */
export const hasGuestStarter = async (database: AppDatabase = db): Promise<boolean> =>
	(await getMeta("hasGuestStarter", database)) === true;

/** Whether an entry of the guest shows in full on this target: a line's value shows only with its metric. */
const fits = (entry: EntryData, target: Target | undefined) => {
	const metrics = new Set(target?.metrics.map(({ id }) => id));
	return (
		!!target &&
		entry.details.every(({ values }) => Object.keys(values).every((id) => metrics.has(id)))
	);
};

/**
 * Makes room for the account's own starter, before the page that holds it is applied. The guest's becomes a protocol with
 * new target ids. A guest's entry stays where it is when the account's starter has its target, and otherwise moves to the
 * new protocol's. A guest's deletion of the starter is dropped. Inside a transaction over all tables.
 *
 * Returns whether to pull from the beginning again: an earlier page can have had the account's entry for a day whose
 * guest's entry has moved, and it was skipped for that one.
 */
export async function settleGuestStarterIn(
	database: AppDatabase,
	changes: PulledChange[],
	isLastPage: boolean
): Promise<boolean> {
	if (!(await hasGuestStarter(database))) return false;
	const pulled = changes.find(({ type, id }) => type === "protocol" && id === STARTER_PROTOCOL_ID);
	if (!pulled && !isLastPage) return false;
	await setMeta("hasGuestStarter", false, database);
	const guests = await database.protocols.get(STARTER_PROTOCOL_ID);
	// Without a starter of the account's, the guest's is the only one and joins like any other record
	if (pulled?.type !== "protocol" || pulled.deleted || !guests) return false;

	if (guests.data) {
		const own = new Map(pulled.data.targets.map((target) => [target.id, target]));
		const guestsIds = new Set(guests.data.targets.map(({ id }) => id));
		// Nobody has edited the account's, and the guest's has all of its targets: nothing is lost with it
		if (isUntouched(pulled) && [...own.keys()].every((id) => guestsIds.has(id))) return false;
		if (JSON.stringify(guests.data) !== JSON.stringify(pulled.data))
			await keepAsOwnIn(database, guests.data, pulled.data.name, own);
	}
	// Whatever its stamp, so that the account's is applied
	await database.protocols.delete(STARTER_PROTOCOL_ID);
	await database.outbox.delete(outboxKey("protocol", STARTER_PROTOCOL_ID));
	return true;
}

async function keepAsOwnIn(
	database: AppDatabase,
	guests: ProtocolData,
	accountsName: string,
	accountsTargets: ReadonlyMap<string, Target>
) {
	const name =
		guests.name.trim() === accountsName.trim()
			? truncate(guests.name, DATA_LIMITS.protocolName - GUEST_SUFFIX.length) + GUEST_SUFFIX
			: guests.name;
	const targets = guests.targets.map((target) => ({ ...target, id: crypto.randomUUID() }));
	await putProtocol(database, crypto.randomUUID(), { ...guests, name, targets });

	for (const [index, { id }] of guests.targets.entries()) {
		const newId = targets[index]?.id;
		if (newId === undefined) continue;
		const rows = await database.entries.where("targetId").equals(id).toArray();
		for (const { id: entryId, date, data } of rows) {
			// Only what the guest has made: an earlier page can have brought entries of the account
			const isGuests = (await database.outbox.get(outboxKey("entry", entryId))) !== undefined;
			if (!isGuests || !data || fits(data, accountsTargets.get(id))) continue;
			await putEntry(database, date, newId, { ...data, targetId: newId });
			// Never sent under the old id, so it needs no tombstone
			await database.entries.delete(entryId);
			await database.outbox.delete(outboxKey("entry", entryId));
		}
	}
}
