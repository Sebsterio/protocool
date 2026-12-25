// Edits of a protocol's target list. Pure: each returns a new array and leaves its input alone. Targets are matched by id
// (an entry refers to its target by id), not by object identity.
import { DATA_LIMITS } from "@app/shared";
import type { ProtocolData } from "@app/shared";

import { truncate } from "@/utils/text";

export type Target = ProtocolData["targets"][number];

/** A protocol has at most this many targets (shared/src/sync.ts). */
export const MAX_TARGETS = DATA_LIMITS.targets;
/** Appended to the name of a duplicated target or protocol (P-5, P-18). */
export const COPY_SUFFIX = " (copy)";
const MAX_TARGET_NAME = DATA_LIMITS.targetName;

/** The new target goes at the end (P-17). At the limit, hidden targets included, nothing is added (P-19). */
export const addTarget = (targets: Target[], target: Target): Target[] =>
	targets.length >= MAX_TARGETS ? [...targets] : [...targets, target];

/**
 * A blank target for Add target (P-17): a new id, no name, the default icon, and no levels or metrics. It isn't a valid
 * record until the editor gives it a name and a level or a metric (P-29), so it lives only in the editor until Save.
 */
export const newTarget = (icon: string): Target => ({
	id: crypto.randomUUID(),
	name: "",
	icon,
	levels: [],
	metrics: [],
});

/** Hide: the target stays in place, flagged hidden (P-21, P-22). */
export const hideTarget = (targets: Target[], targetId: string): Target[] =>
	targets.map((t) => (t.id === targetId ? { ...t, hidden: true } : t));

/** Show: the flag goes and the target moves to the end of the list (P-20). */
export function showTarget(targets: Target[], targetId: string): Target[] {
	const target = targets.find((t) => t.id === targetId);
	if (!target) return [...targets];
	const { hidden: _hidden, ...shown } = target;
	return [...targets.filter((t) => t.id !== targetId), shown];
}

export const deleteTarget = (targets: Target[], targetId: string): Target[] =>
	targets.filter((f) => f.id !== targetId);

export const replaceTarget = (targets: Target[], targetId: string, replacement: Target): Target[] =>
	targets.map((f) => (f.id === targetId ? replacement : f));

/**
 * Inserts a copy before the original. The copy is a new target (new id), so it has its own history. Its name is cut so
 * that name + " (copy)" fits the schema, or " (copy 2)" and so on when that name is taken (P-25); at the target limit
 * nothing is added.
 */
export function duplicateTarget(targets: Target[], targetId: string): Target[] {
	const index = targets.findIndex((f) => f.id === targetId);
	const original = targets[index];
	if (!original || targets.length >= MAX_TARGETS) return [...targets];
	const taken = new Set(targets.map((t) => t.name.trim()));
	const nameWith = (suffix: string) =>
		truncate(original.name, MAX_TARGET_NAME - suffix.length) + suffix;
	let name = nameWith(COPY_SUFFIX);
	for (let n = 2; taken.has(name.trim()); n++) name = nameWith(` (copy ${n})`);
	const copy: Target = { ...original, id: crypto.randomUUID(), name };
	return [...targets.slice(0, index), copy, ...targets.slice(index)];
}

/**
 * Swaps the target with its nearest neighbour of the same kind (visible or hidden), so a move in the visible list steps
 * over hidden targets, which keep their places (P-22). At either end nothing changes.
 */
export function moveTarget(
	targets: Target[],
	targetId: string,
	direction: "up" | "down"
): Target[] {
	const from = targets.findIndex((f) => f.id === targetId);
	const a = targets[from];
	if (!a) return [...targets];
	const step = direction === "up" ? -1 : 1;
	let to = from + step;
	while (targets[to] && !!targets[to]!.hidden !== !!a.hidden) to += step;
	const b = targets[to];
	if (!b) return [...targets];
	const moved = [...targets];
	moved[from] = b;
	moved[to] = a;
	return moved;
}

// Whether a list of names, compared as the records store them (trimmed), repeats one
const hasRepeat = (names: string[]) => new Set(names.map((n) => n.trim())).size < names.length;

/**
 * The first thing wrong with a target that the sync or the spec would refuse, or null. Checked at Save, not per
 * keystroke, so a name can grow through a prefix that another target uses. `otherNames` are the protocol's other
 * targets' names: a target's name is unique among them (P-25), and labels within its levels and its metrics (P-27, P-28).
 */
export function validateTarget(
	{ name, description = "", levels, metrics }: Omit<Target, "id" | "icon" | "hidden">,
	otherNames: string[] = []
): string | null {
	const tooLong = (text: string) =>
		text.trim().length < 1 || text.trim().length > DATA_LIMITS.label;
	if (!name.trim() || name.trim().length > DATA_LIMITS.targetName)
		return `The target name must be 1 to ${DATA_LIMITS.targetName} characters.`;
	if (otherNames.some((other) => other.trim() === name.trim()))
		return "Another target in this protocol has that name.";
	if (description.length > DATA_LIMITS.targetDescription)
		return `The description can be up to ${DATA_LIMITS.targetDescription} characters.`;
	if ([...levels, ...metrics].some((item) => tooLong(item.label)))
		return `Every level and metric needs a label of 1 to ${DATA_LIMITS.label} characters.`;
	if (hasRepeat(levels.map((l) => l.label)) || hasRepeat(metrics.map((m) => m.label)))
		return "Labels must be unique among the levels, and among the metrics.";
	if (!levels.length && !metrics.length) return "A target needs at least one level or one metric.";
	return null;
}
