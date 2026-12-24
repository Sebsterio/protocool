import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import type { CellRef, OpenedCell } from "@/contexts/modal";
import { transferEntry } from "@/data/entries";
import type { EntryStamp, TransferResult } from "@/data/entries";
import { copyEntry } from "@/data/entry-utils";
import { useCallback, useEffect, useRef, useState } from "react";

import { copyForDay, dayOf, skippedValues } from "@/containers/entry-modal/entry-modal.utils";
import { fromLocalDate } from "@/utils/date";
import { findTrackerCell } from "@/utils/tracker-cell";

import { isSameCell } from "./tracker.utils";

/** Duplicate and Move from the quick bar, which write without the modal (D-7, D-8). */
export type TransferKind = "duplicate" | "move";

interface Transfer {
	kind: TransferKind;
	source: CellRef;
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
	/** Takes a press on a cell outside this pick mode. */
	pressCell: (cell: CellRef) => void;
}

/** The pick mode of the quick bar's Duplicate and Move, and their write. It ends when the Tracker leaves. */
export function useTransfer({ write, select, pressCell }: TransferOptions) {
	const { showToast, isUndoing } = useModal();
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
		(kind: TransferKind, source: CellRef) => {
			// The quick bar, which has the focus, goes (T-10)
			focusCell(source);
			select(null);
			change({ kind, source });
		},
		[select, change]
	);

	/** Ends the pick mode with nothing written, and the source is selected again. */
	const cancel = useCallback(() => {
		if (latest.current) end(latest.current.source);
	}, [end]);

	const { commit, isPending } = write;
	const writeTo = useCallback(
		(to: CellRef, replacing: EntryStamp) =>
			commit(async () => {
				const current = latest.current;
				if (!current) return;
				const { kind, source } = current;
				const result = await transferEntry(source, to, {
					isMove: kind === "move",
					replacing,
					copy: (from, target) => copyForDay(copyEntry(from, target), dayOf(to.date)),
				});
				if (result.status === "occupied")
					return change({
						kind,
						source,
						confirming: { ...to, ...result.destination },
						isAgain: !!current.confirming,
					});
				end(result.status === "written" ? to : source);
				showToast({
					...to,
					text: summary(current, to, result),
					undo: result.status === "written" ? result.undo : undefined,
				});
			}),
		[commit, change, end, showToast]
	);

	const handleCell = useCallback(
		(cell: CellRef) => {
			const current = latest.current;
			if (!current) return pressCell(cell);
			// An Undo that then failed would have lost its toast to this write's
			if (current.confirming || isUndoing || isPending) return;
			if (isSameCell(current.source, cell)) return cancel();
			// An entry moves only in its own row (D-8)
			if (current.kind === "move" && cell.targetId !== current.source.targetId) return;
			void writeTo(cell, null);
		},
		[pressCell, cancel, writeTo, isUndoing, isPending]
	);

	const confirmReplace = useCallback(() => {
		const cell = latest.current?.confirming;
		if (cell) void writeTo(cell, cell.stamp);
	}, [writeTo]);

	/** Leaves the destination as it was, and the pick mode goes on. */
	const cancelReplace = useCallback(() => {
		if (!latest.current) return;
		const { kind, source } = latest.current;
		change({ kind, source });
	}, [change]);

	return { transfer, start, handleCell, cancel, confirmReplace, cancelReplace };
}

function focusCell({ date, targetId }: CellRef) {
	const cell = findTrackerCell(date, targetId);
	if (cell instanceof HTMLElement) cell.focus({ preventScroll: true });
}
