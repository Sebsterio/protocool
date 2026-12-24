// The Entry modal's copy of the entry, and how it goes together with what the database holds (spec: tracker.md, M-24, M-28,
// M-30). Every part (the lines, the level, the notes) is on its own: it can be edited, stored, and changed elsewhere. No
// React and no database here.
import type { EntryResume } from "@/contexts/modal";
import type { PartsResult } from "@/data/entries";
import { ENTRY_PARTS, isSamePart, partsOf } from "@/data/entry-utils";
import type { EntryPart, EntryParts } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryLevel, Line } from "@app/shared";

import { lineOf, rowOf } from "./entry-modal.utils";
import type { Row } from "./entry-modal.utils";

export interface EntryDraft {
	/** The parts as the modal shows them. */
	rows: Row[];
	level: EntryLevel | null;
	notes: string;
	/** What the database held when the modal last looked. */
	stored: EntryParts;
	/** The version of each part that an edit may replace; another one asks first (M-24). */
	expected: EntryParts;
	/** What Undo puts back (M-28). */
	baseline: EntryParts;
	/** The parts edited since the modal opened. */
	edited: ReadonlySet<EntryPart>;
	/** The edited parts that the next autosave stores. */
	waiting: ReadonlySet<EntryPart>;
	/** Something was stored since the modal opened. */
	hasStored: boolean;
}

type Metrics = Pick<Target, "metrics">;

const NONE: ReadonlySet<EntryPart> = new Set();
const withPart = (parts: ReadonlySet<EntryPart>, part: EntryPart) => new Set([...parts, part]);
const without = (parts: ReadonlySet<EntryPart>, gone: readonly EntryPart[]) =>
	new Set([...parts].filter((part) => !gone.includes(part)));
/** `parts` with this one as in `from`. */
const take = (parts: EntryParts, part: EntryPart, from: EntryParts): EntryParts => ({
	...parts,
	[part]: from[part],
});

/** A line keeps its row's key when others come in its place, so an input there keeps the focus. */
const rowsOf = (target: Metrics, lines: Line[], shown: Row[] = []): Row[] =>
	lines.map((line, i) => {
		const row = rowOf(target, line);
		return { ...row, key: shown[i]?.key ?? row.key };
	});

/** The draft as the modal opens, or returns after a cancelled pick with the Undo it had (D-1). */
export function openDraft(
	target: Metrics,
	entry: Parameters<typeof partsOf>[0],
	resume?: EntryResume
): EntryDraft {
	const stored = partsOf(entry);
	// A part that changed elsewhere meanwhile shows as it is now, so Undo goes back to that
	const baseline = resume
		? ENTRY_PARTS.filter((part) => isSamePart(part, stored, resume.stored)).reduce(
				(parts, part) => take(parts, part, resume.baseline),
				stored
			)
		: stored;
	return {
		rows: rowsOf(target, stored.details),
		level: stored.level,
		notes: stored.notes,
		stored,
		expected: stored,
		baseline,
		edited: NONE,
		waiting: NONE,
		hasStored: false,
	};
}

/** The parts as they would be stored now. */
export function valuesOf(target: Metrics, draft: EntryDraft): EntryParts {
	const { rows, level, notes, stored, edited } = draft;
	return {
		details: edited.has("details") ? linesOf(target, rows, stored.details) : stored.details,
		level,
		notes: notes.trim() ? notes : "",
	};
}

/** The rows as lines. When they show what is stored, that is what they are, with any values of removed metrics (M-21). */
function linesOf(target: Metrics, rows: Row[], stored: Line[]): Line[] {
	const details = rows.map((row) => lineOf(target, row));
	const asShown = stored.map((line) => lineOf(target, rowOf(target, line)));
	return isSamePart("details", { details }, { details: asShown }) ? stored : details;
}

type Edit = Partial<Pick<EntryDraft, "rows" | "level" | "notes">>;

/** The draft after the user has edited a part. */
export const editPart = (draft: EntryDraft, part: EntryPart, edit: Edit): EntryDraft => ({
	...draft,
	...edit,
	edited: withPart(draft.edited, part),
	waiting: withPart(draft.waiting, part),
});

/** Whether an edit isn't stored, or no longer (M-20, M-24). */
export function hasUnstored(target: Metrics, draft: EntryDraft): boolean {
	const values = valuesOf(target, draft);
	return [...draft.edited].some((part) => !isSamePart(part, values, draft.stored));
}

/** The draft with this part as in `version`, which is what Undo goes back to from now on. */
function showPart(
	target: Metrics,
	draft: EntryDraft,
	part: EntryPart,
	version: EntryParts
): EntryDraft {
	const shown =
		part === "details"
			? { rows: rowsOf(target, version.details, draft.rows) }
			: { [part]: version[part] };
	return { ...draft, ...shown, ...agreeTo(draft, part, version) };
}
const agreeTo = ({ expected, baseline }: EntryDraft, part: EntryPart, version: EntryParts) => ({
	expected: take(expected, part, version),
	baseline: take(baseline, part, version),
});

/** After a look at the database: what changed elsewhere shows, except in a part that the user has edited (M-24). */
export function withFound(target: Metrics, draft: EntryDraft, stored: EntryParts): EntryDraft {
	const values = valuesOf(target, draft);
	const changed = ENTRY_PARTS.filter((part) => !isSamePart(part, stored, draft.expected));
	return changed.reduce<EntryDraft>(
		(next, part) => {
			if (!draft.edited.has(part)) return showPart(target, next, part, stored);
			// The same edit, made elsewhere
			if (isSamePart(part, stored, values)) return { ...next, ...agreeTo(next, part, stored) };
			return next;
		},
		{ ...draft, stored }
	);
}

/** After `sent` was written: the user may have gone on editing meanwhile. */
export function withWritten(
	target: Metrics,
	draft: EntryDraft,
	sent: Partial<EntryParts>,
	{ before, after, conflicts }: PartsResult
): EntryDraft {
	const [found, stored] = [partsOf(before.entry), partsOf(after.entry)];
	const written = ENTRY_PARTS.filter((part) => part in sent && !conflicts.includes(part));
	const agreed = written.reduce<EntryDraft>((next, part) => {
		// A level from elsewhere, which this one has replaced (M-24)
		const isFromElsewhere = !isSamePart(part, found, draft.expected);
		return {
			...next,
			expected: take(next.expected, part, stored),
			baseline: isFromElsewhere ? take(next.baseline, part, found) : next.baseline,
		};
	}, draft);
	const next = withFound(target, agreed, stored);
	const values = valuesOf(target, next);
	return {
		...next,
		waiting: without(
			next.waiting,
			written.filter((part) => isSamePart(part, values, stored))
		),
		hasStored: next.hasStored || before.stamp?.hlc !== after.stamp?.hlc,
	};
}

/** Overwrite (M-24): the next save may replace this version of the part. */
export const overwritePart = (
	draft: EntryDraft,
	part: EntryPart,
	version: EntryParts
): EntryDraft => ({ ...draft, ...agreeTo(draft, part, version) });

/** Use the newer one (M-24): the edit of this part goes. */
export const dropEdit = (target: Metrics, draft: EntryDraft, part: EntryPart): EntryDraft => ({
	...showPart(target, draft, part, draft.stored),
	edited: without(draft.edited, [part]),
	waiting: without(draft.waiting, [part]),
});

/** Cancel in the warning (M-24): nothing asks about these parts again before their next edit, or before the modal closes. */
export const stopWaiting = (draft: EntryDraft, parts: readonly EntryPart[]): EntryDraft => ({
	...draft,
	waiting: without(draft.waiting, parts),
});

/** Closing without saving (M-30): of a part that changed elsewhere, Undo has nothing of the user's to take back (M-28). */
export const abandonEdits = (draft: EntryDraft): EntryDraft =>
	[...draft.edited]
		.filter((part) => !isSamePart(part, draft.stored, draft.expected))
		.reduce((next, part) => ({ ...next, ...agreeTo(next, part, draft.stored) }), draft);
