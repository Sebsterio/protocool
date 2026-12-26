import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import type { CellRef, TransferKind } from "@/contexts/modal";
import type { PressFunction } from "@/data/appearance";
import { updateEntry } from "@/data/entries";
import type { Target } from "@/data/protocol-targets";
import { useCurrentProtocol } from "@/data/protocols";
import type { EntryData } from "@app/shared";
import { useCallback, useMemo } from "react";

import { dayOf, shortCellName } from "@/containers/entry-modal/entry-modal.utils";
import type { Day } from "@/containers/entry-modal/entry-modal.utils";
import { fromLocalDate } from "@/utils/date";

import { cycleLevel, markAllDone, markNextDone } from "./press-functions";
import { visibleTargets } from "./tracker.utils";

interface Edit {
	change: (entry: EntryData, target: Target, day: Day) => EntryData | null;
	/** What the toast says it did, before the cell's name. */
	done: (entry: EntryData, target: Target) => string;
	/** What it says when there was nothing to do. */
	nothing: string;
}

const ticked = (entry: EntryData) =>
	`${entry.details.filter((line) => line.done).length} of ${entry.details.length}`;

const levelSummary = ({ level }: EntryData, { levels }: Target) => {
	if (!level) return "Cleared the level";
	const label = levels.find(({ id }) => id === level.levelId)?.label ?? "the custom level";
	return `Set ${label} to ${level.done ? "done" : "planned"}`;
};

/** The functions that write to the pressed cell. On a future day nothing can be done yet (M-8, M-12). */
const EDITS: Record<"cycleLevel" | "doneAll" | "doneNext", Edit> = {
	cycleLevel: {
		change: cycleLevel,
		done: levelSummary,
		nothing: "No level to change",
	},
	doneAll: {
		change: (entry, _, day) => (day === "future" ? null : markAllDone(entry)),
		done: () => "Set to done",
		nothing: "Nothing to set to done",
	},
	doneNext: {
		change: (entry, _, day) => (day === "future" ? null : markNextDone(entry)),
		done: (entry) => `Ticked a line, ${ticked(entry)} done`,
		nothing: "No line to tick",
	},
};

interface PressFunctionOptions {
	/** The Tracker's writes: while one runs, no other starts. */
	write: Commit;
	/** Starts the pick of a destination (D-7, D-8). */
	startTransfer: (kind: TransferKind, cell: CellRef) => void;
	/** Shows the cell's note in the quick bar (Q-13). */
	openNote: (cell: CellRef) => void;
}

/** Runs a press's function on a cell, at once (T-20, T-22). */
export function usePressFunctions({ write, startTransfer, openNote }: PressFunctionOptions) {
	const { openCell, cancelOpening, showToast, isUndoing } = useModal();
	const protocol = useCurrentProtocol();
	const targets = useMemo(() => visibleTargets(protocol), [protocol]);
	const { commit, isPending } = write;

	return useCallback(
		(name: PressFunction, cell: CellRef) => {
			const target = targets.find(({ id }) => id === cell.targetId);
			// An Undo that then failed would have lost its toast to this one's
			if (!target || isPending || isUndoing) return;
			const cellName = `${target.name}, ${fromLocalDate(cell.date).toDateString()}`;
			switch (name) {
				case "nothing":
					return;
				case "note":
					return openNote(cell);
				case "edit":
					return openCell(cell);
				case "duplicate":
				case "move":
					return openCell(cell, {
						onRead: ({ entry }) => {
							if (entry) startTransfer(name, cell);
							else showToast({ ...cell, text: `Nothing to ${name}: ${cellName}.` });
						},
					});
			}
			const edit = EDITS[name];
			// Edit may still be reading the cell, and would open what was there before this write
			cancelOpening();
			void commit(async () => {
				let written: EntryData | null = null;
				const result = await updateEntry(cell.date, cell.targetId, (entry) => {
					written = edit.change(entry, target, dayOf(cell.date));
					return written;
				});
				if (result.status !== "written" || !written)
					return showToast({ ...cell, text: `${edit.nothing}: ${cellName}.` });
				showToast({
					...cell,
					text: `${edit.done(written, target)}: ${cellName}.`,
					undo: [{ ...cell, entry: result.replaced ?? null, stamp: result.stamp }],
					undone: shortCellName(target, cell.date),
				});
			});
		},
		[
			targets,
			isPending,
			isUndoing,
			openCell,
			cancelOpening,
			commit,
			showToast,
			startTransfer,
			openNote,
		]
	);
}
