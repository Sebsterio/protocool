import { newLocalId } from "@/data/ids";
import type { TargetChanges } from "@/data/protocol-edits";
import type { Target } from "@/data/protocol-targets";
import { DATA_LIMITS } from "@workout-optimizer/shared";

import { cleanInput } from "@/utils/text";

export type Level = Target["levels"][number];
export type Metric = Target["metrics"][number];
/** The row an input belongs to: a data-index attribute (a string), or a number. */
type Index = string | number | undefined;
/** What an input holds: text, a number or a checkbox. */
export type InputValue = string | number | boolean;

// What the sync accepts for a target (shared/src/sync.ts); a target over these would be rejected for good.
export const LIMITS = {
	levels: DATA_LIMITS.levels,
	metrics: DATA_LIMITS.metrics,
	intensity: DATA_LIMITS.intensity,
	recovery: DATA_LIMITS.recovery,
	metricValue: DATA_LIMITS.value,
};

export const isUnique = <T extends object>(val: unknown, arr: T[], propName: keyof T) =>
	arr.every((item) => item[propName] !== val);

export const getUniqueLabel = (arr: { label: string }[]) => {
	let newLabel = "new";
	let i = 1;
	while (!isUnique(newLabel, arr, "label")) {
		newLabel = "new-" + i;
		i++;
	}
	return newLabel;
};

// Text drops control characters and lone surrogates, which the records' string rule refuses (ADR 0032)
export const getValueFromInput = (type: string, checked: boolean, value: string): InputValue =>
	type === "checkbox"
		? checked
		: type === "number"
			? Number.isFinite(Number(value))
				? Number(value)
				: 0
			: cleanInput(value);

// A number metric's default is a whole number from 0 to 999, like the values in lines (P-27, M-4)
export const clampMetricDefault = (value: InputValue): InputValue =>
	typeof value === "number" ? Math.min(LIMITS.metricValue, Math.max(0, Math.round(value))) : value;

// Level values are whole numbers in a range
export const clampLevelValue = (name: string, value: InputValue): InputValue => {
	const max =
		name === "intensity" ? LIMITS.intensity : name === "recovery" ? LIMITS.recovery : null;
	return max === null ? value : Math.min(max, Math.max(0, Math.round(Number(value))));
};

export const getUpdatedArray = <T extends object>(
	arr: T[],
	index: Index,
	name: string,
	val: InputValue
): T[] =>
	// The name is one of the item's own props (an input's name), so the item keeps its shape.
	arr.map((item, i) => (i === Number(index) ? ({ ...item, [name]: val } as T) : item));

export const getSplicedArray = <T>(arr: T[], index: Index, count = 1): T[] => {
	const newArr = [...arr];
	newArr.splice(Number(index), count);
	return newArr;
};

export const newLevel = (levels: Level[]): Level => ({
	id: newLocalId(),
	label: getUniqueLabel(levels),
	intensity: 1,
	recovery: 1,
});

export const newMetric = (metrics: Metric[]): Metric => ({
	id: newLocalId(),
	label: getUniqueLabel(metrics),
	type: "number",
	default: 1,
});

// Changing the type resets the default to the new type's: 1 for a number, unticked for a checkbox (P-27)
export const withType = (metric: Metric, type: Metric["type"]): Metric =>
	type === "checkbox"
		? { id: metric.id, label: metric.label, type, default: false }
		: { id: metric.id, label: metric.label, type, default: 1 };

/**
 * The edited metrics, where a metric whose type differs from its saved version gets a new id, so the values stored
 * under the old type count as a removed metric's (P-27, M-21). Compared at Save, so switching a type and back keeps
 * the id.
 */
export const renewRetypedIds = (saved: Metric[], edited: Metric[]): Metric[] =>
	edited.map((metric) => {
		const before = saved.find((m) => m.id === metric.id);
		return before && before.type !== metric.type ? { ...metric, id: newLocalId() } : metric;
	});

/** The fields the menu edits, as it holds them: no description is an empty one. */
type Draft = Required<TargetChanges>;

/**
 * The fields whose draft differs from the target the menu started from, so Save leaves the others as they are by then.
 * Names and labels are compared as the records store them (trimmed).
 */
export function changedFields(before: Target, draft: Draft): TargetChanges {
	const changes: TargetChanges = {};
	if (draft.name.trim() !== before.name) changes.name = draft.name;
	if (draft.description !== (before.description ?? "")) changes.description = draft.description;
	if (draft.icon !== before.icon) changes.icon = draft.icon;
	if (!isSame(draft.levels, before.levels)) changes.levels = draft.levels;
	if (!isSame(draft.metrics, before.metrics)) changes.metrics = draft.metrics;
	return changes;
}

// Plain data whose keys stay in the schema's order, so equal lists give equal text
const asText = (items: (Level | Metric)[]) =>
	JSON.stringify(items.map((item) => ({ ...item, label: item.label.trim() })));
const isSame = (a: (Level | Metric)[], b: (Level | Metric)[]) => asText(a) === asText(b);
