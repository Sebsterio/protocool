// Edits of a saved protocol and its targets, by id (P-15 to P-30). Each reads the record and patches it in one
// transaction, so a change made since the screen was drawn (another tab, a sync) stays, and whatever depends on the
// record (the 30 targets, unique names) is decided against it as it is now. When the protocol or target is gone, an
// edit throws and writes nothing: it never brings a deleted record back.
import { ProtocolData } from "@app/shared";

import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import {
	MAX_TARGETS,
	addTarget,
	deleteTarget,
	duplicateTarget,
	hideTarget,
	moveTarget,
	replaceTarget,
	showTarget,
	validateTarget,
} from "./protocol-targets.ts";
import type { Target } from "./protocol-targets.ts";
import { archiveTargets, deleteDataOf, getProtocol } from "./protocols.ts";
import type { SavedProtocol } from "./protocols.ts";
import { putProtocol, write } from "./write.ts";

/** What the protocol editor's Save can change. */
export type ProtocolChanges = Partial<Pick<ProtocolData, "name" | "description">>;
/** What the target editor's Save can change; an empty description removes it. */
export type TargetChanges = Partial<Omit<Target, "id" | "hidden">>;

const gone = (what: "protocol was deleted" | "target was removed") =>
	new Error(`This ${what} in another tab or on another device. Nothing was changed.`);

/** The protocol as it is now. Only inside `write`. */
async function currentProtocol(database: AppDatabase, protocolId: string): Promise<SavedProtocol> {
	const protocol = await getProtocol(protocolId, database);
	if (!protocol) throw gone("protocol was deleted");
	return protocol;
}

/** The data as it would be stored (trimmed, its keys in the schema's order), as text; null when it isn't valid. */
function storedForm(data: ProtocolData): string | null {
	const result = ProtocolData.safeParse(data);
	return result.success ? JSON.stringify(result.data) : null;
}

/**
 * Writes the current protocol with the given changes. When that stores the same data, it writes nothing: a new stamp
 * would only beat other devices' changes. Only inside `write`.
 */
async function putChanges(
	database: AppDatabase,
	{ id, ...data }: SavedProtocol,
	changes: Partial<ProtocolData>
) {
	const changed = { ...data, ...changes };
	const form = storedForm(changed);
	// Invalid data goes on to putProtocol, which refuses it with the reason
	if (form === null || form !== storedForm(data)) await putProtocol(database, id, changed);
}

/** Replaces the target list, and nothing else, with what `edit` makes of the current one. Only inside `write`. */
async function putTargets(
	database: AppDatabase,
	protocolId: string,
	edit: (targets: Target[]) => Target[]
) {
	const protocol = await currentProtocol(database, protocolId);
	await putChanges(database, protocol, { targets: edit(protocol.targets) });
}

/** `putTargets` for an edit of one target, which must still be in the protocol. Only inside `write`. */
const putTarget = (
	database: AppDatabase,
	protocolId: string,
	targetId: string,
	edit: (targets: Target[], target: Target) => Target[]
) =>
	putTargets(database, protocolId, (targets) => {
		const target = targets.find((t) => t.id === targetId);
		if (!target) throw gone("target was removed");
		return edit(targets, target);
	});

function refuseWhenFull(targets: Target[]) {
	if (targets.length >= MAX_TARGETS)
		throw new Error(`A protocol holds at most ${MAX_TARGETS} targets.`);
}

/** No description is stored as no field, not as an empty one (P-25). */
function withoutEmptyDescription(target: Target): Target {
	const cleaned = { ...target };
	if (!cleaned.description) delete cleaned.description;
	return cleaned;
}

/** Refuses a target that breaks the target editor's rules (P-25 to P-29) among the protocol's other targets. */
function refuseInvalid(targets: Target[], target: Target) {
	const others = targets.filter((t) => t.id !== target.id).map((t) => t.name);
	const problem = validateTarget(target, others);
	if (problem) throw new Error(problem);
}

/** Changes the given fields only (P-15). Returns the protocol as saved: the schema trims the name. */
export const updateProtocol = (
	protocolId: string,
	changes: ProtocolChanges,
	database: AppDatabase = db
): Promise<SavedProtocol> =>
	write(database, async () => {
		await putChanges(database, await currentProtocol(database, protocolId), changes);
		return currentProtocol(database, protocolId);
	});

/** Adds new targets at the end of the list, all or none (P-17, P-39), unless the protocol is full by now (P-19). */
export const addTargetsTo = (protocolId: string, added: Target[], database: AppDatabase = db) =>
	write(database, () =>
		putTargets(database, protocolId, (current) =>
			added.reduce((targets, target) => {
				refuseWhenFull(targets);
				refuseInvalid(targets, target);
				return addTarget(targets, withoutEmptyDescription(target));
			}, current)
		)
	);

export const addTargetTo = (protocolId: string, target: Target, database: AppDatabase = db) =>
	addTargetsTo(protocolId, [target], database);

/** Changes the given fields only; the target keeps its id, its place and its hidden flag (P-22, P-30). */
export const updateTarget = (
	protocolId: string,
	targetId: string,
	changes: TargetChanges,
	database: AppDatabase = db
) =>
	write(database, () =>
		putTarget(database, protocolId, targetId, (targets, target) => {
			const updated = withoutEmptyDescription({ ...target, ...changes });
			refuseInvalid(targets, updated);
			return replaceTarget(targets, targetId, updated);
		})
	);

/** Inserts a copy before the original (P-18), unless the protocol is full by now (P-19). */
export const duplicateTargetIn = (
	protocolId: string,
	targetId: string,
	database: AppDatabase = db
) =>
	write(database, () =>
		putTarget(database, protocolId, targetId, (targets) => {
			refuseWhenFull(targets);
			return duplicateTarget(targets, targetId);
		})
	);

/** Up and Down (P-16). */
export const moveTargetIn = (
	protocolId: string,
	targetId: string,
	direction: "up" | "down",
	database: AppDatabase = db
) =>
	write(database, () =>
		putTarget(database, protocolId, targetId, (targets) => moveTarget(targets, targetId, direction))
	);

/** Hide (P-21): the target stays in its place, hidden. A target hidden meanwhile stays as it is. */
export const hideTargetIn = (protocolId: string, targetId: string, database: AppDatabase = db) =>
	write(database, () =>
		putTarget(database, protocolId, targetId, (targets) => hideTarget(targets, targetId))
	);

/** Show (P-20): the target returns to the end of the list. A target shown meanwhile stays where it is. */
export const showTargetIn = (protocolId: string, targetId: string, database: AppDatabase = db) =>
	write(database, () =>
		putTarget(database, protocolId, targetId, (targets, target) =>
			target.hidden ? showTarget(targets, targetId) : targets
		)
	);

/** Removes a target: Archive (P-21), or with `deleteData` Delete, which deletes its entries too, all or nothing. */
export const deleteTargetFrom = (
	protocolId: string,
	targetId: string,
	database: AppDatabase = db,
	options: { deleteData?: boolean } = {}
) =>
	write(database, async () => {
		const protocol = await currentProtocol(database, protocolId);
		await putTarget(database, protocolId, targetId, (targets) => deleteTarget(targets, targetId));
		if (options.deleteData) await deleteDataOf(database, [targetId]);
		else {
			const removed = protocol.targets.filter((t) => t.id === targetId);
			await archiveTargets(database, protocol, removed);
		}
	});
