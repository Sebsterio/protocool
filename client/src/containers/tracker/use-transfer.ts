import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import type { CellRef, EntryResume, OpenedCell, TransferKind } from "@/contexts/modal";
import { transferEntry } from "@/data/entries";
import type { EntryStamp, TransferResult } from "@/data/entries";
import { copyEntry } from "@/data/entry-utils";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { copyForDay, dayOf, skippedValues } from "@/containers/entry-modal/entry-modal.utils";
import { fromLocalDate } from "@/utils/date";
import { findTrackerCell } from "@/utils/tracker-cell";

import { isSameCell } from "./tracker.utils";

interface Transfer {
	kind: TransferKind;
	source: CellRef;
	/** It was started from the source's modal, which returns when the user cancels (D-1). */
	resume?: EntryResume;
	/** The picked destination already holds an entry, until the user confirms. */
	confirming?: OpenedCell;
	/** The user agreed to replace an entry that has changed since. */
	isAgain?: boolean;
}

/** What the toast says about a transfer that is over. */
function summary(
	{ kind, source }: Transfer,
	to: CellRef,
	result: Exclude<TransferResult, { status: "occupied" }>
): string {
	const done = kind === "move" ? "moved" : "copied";
	if (result.status === "gone") return `Nothing was ${done}: the entry is gone.`;
	const day = (date: string) => fromLocalDate(date).toDateString();
	const name = result.destination.name;
	if (result.status === "empty")
		return `Nothing was ${done}: ${name} has no metric for these values.`;
	const from = `${result.source.name}, ${day(source.date)}`;
	const text = `${kind === "move" ? "Moved" : "Copied"} ${from} to ${name}, ${day(to.date)}.`;
	return result.skipped.length
		? `${text} Skipped ${skippedValues(result.destination, result.skipped)}.`
		: text;
}

interface TransferOptions {
	/** The Tracker's writes: while one runs, nothing else is picked. */
	write: Commit;
	select: (cell: CellRef | null) => void;
	isSelected: (cell: CellRef) => boolean;
}

/** The pick mode of Duplicate and Move (D-1), and their write. It ends when the Tracker leaves. */
export function useTransfer({ write, select, isSelected }: TransferOptions) {
	const { openCell, setStartPicking, showToast, isUndoing } = useModal();
	const [transfer, setTransfer] = useState<Transfer | null>(null);
	// The same state, already before it renders: a second click must not act on the old one
	const latest = useRef<Transfer | null>(null);
	const change = useCallback((next: Transfer | null) => {
		latest.current = next;
		setTransfer(next);
	}, []);

	// After the pick mode, the focus goes to the cell that is selected then (T-10). In an effect, because the question's
	// dialog keeps the page inert until it has closed, and then gives the focus back itself
	const toFocus = useRef<CellRef | null>(null);
	useEffect(() => {
		if (transfer || !toFocus.current) return;
		focusCell(toFocus.current);
		toFocus.current = null;
	}, [transfer]);
	const end = useCallback(
		(cell: CellRef) => {
			toFocus.current = cell;
			change(null);
			select(cell);
		},
		[change, select]
	);

	const start = useCallback(
		(kind: TransferKind, source: CellRef, resume?: EntryResume) => {
			// The quick bar, which has the focus, goes (T-10)
			focusCell(source);
			select(null);
			change({ kind, source, resume });
		},
		[select, change]
	);

	// The Entry modal starts the pick mode through this. A layout effect, so that it ends as the Tracker leaves
	useLayoutEffect(() => {
		setStartPicking(start);
		return () => setStartPicking(null);
	}, [setStartPicking, start]);

	/** Ends the pick mode with nothing written, and the source is selected again, or its modal returns (D-1). */
	const cancel = useCallback(() => {
		if (!latest.current) return;
		const { source, resume } = latest.current;
		if (!resume) return end(source);
		change(null);
		openCell(source, { resume });
	}, [end, change, openCell]);

	const { commit, isPending } = write;
	const writeTo = useCallback(
		(to: CellRef, replacing: EntryStamp) =>
			commit(async () => {
				const current = latest.current;
				if (!current) return;
				const { source, kind } = current;
				const result = await transferEntry(source, to, {
					isMove: kind === "move",
					replacing,
					copy: (from, target) => copyForDay(copyEntry(from, target), dayOf(to.date)),
				});
				if (result.status === "occupied")
					return change({
						...current,
						confirming: { ...to, ...result.destination },
						isAgain: !!current.confirming,
					});
				end(result.status === "written" ? to : source);
				showToast({
					...to,
					text: summary(current, to, result),
					undo: result.status === "written" ? result.undo : undefined,
					// Back to the source, unless the user has gone on to another cell (D-7)
					onUndone: () => {
						if (isSelected(to)) select(isDrawn(source) ? source : null);
					},
				});
			}),
		[commit, change, end, showToast, isSelected, select]
	);

	/** Takes a press on a cell while the user picks; false otherwise. */
	const pickCell = useCallback(
		(cell: CellRef) => {
			const current = latest.current;
			if (!current) return false;
			// An Undo that then failed would have lost its toast to this write's
			if (current.confirming || isUndoing || isPending) return true;
			if (isSameCell(current.source, cell)) cancel();
			// An entry moves only in its own row (D-8)
			else if (current.kind === "duplicate" || cell.targetId === current.source.targetId)
				void writeTo(cell, null);
			return true;
		},
		[cancel, writeTo, isUndoing, isPending]
	);

	const confirmReplace = useCallback(() => {
		const cell = latest.current?.confirming;
		if (cell) void writeTo(cell, cell.stamp);
	}, [writeTo]);

	/** Leaves the destination as it was, and the pick mode goes on. */
	const cancelReplace = useCallback(() => {
		if (!latest.current) return;
		const { kind, source, resume } = latest.current;
		change({ kind, source, resume });
	}, [change]);

	return { transfer, start, pickCell, cancel, confirmReplace, cancelReplace };
}

/** Far from the destination, the source's day isn't drawn. */
const isDrawn = ({ date, targetId }: CellRef) => !!findTrackerCell(date, targetId);

function focusCell({ date, targetId }: CellRef) {
	const cell = findTrackerCell(date, targetId);
	if (cell instanceof HTMLElement) cell.focus({ preventScroll: true });
}
