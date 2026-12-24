import type { Commit } from "@/contexts/alert";
import { isCellOf, useModal } from "@/contexts/modal";
import type { CellRef } from "@/contexts/modal";
import { deleteEntry, updateEntry, useDayEntries } from "@/data/entries";
import { useCurrentProtocol } from "@/data/protocols";
import type { EntryData } from "@app/shared";

import { dayFrom, deletedSummary } from "@/containers/entry-modal/entry-modal.utils";
import { fromLocalDate } from "@/utils/date";

import { visibleTargets } from "../../tracker.utils";
import type { QuickView } from "../../use-selection";
import { useToday } from "../../use-today";
import type { TransferKind } from "../../use-transfer";

import QuickBar from "./quick-bar";
import { markAllDone, withLevel, withLine } from "./quick-bar.utils";

interface QuickBarContainerProps {
	/** Starts the pick of where the cell's entry goes (D-7, D-8). */
	transfer: (kind: TransferKind) => void;
	/** The selected cell. */
	cell: CellRef;
	view: QuickView;
	setView: (view: QuickView) => void;
	/** Its writes, which the selection waits for. */
	write: Commit;
}

const QuickBarContainer = ({ cell, view, setView, write, transfer }: QuickBarContainerProps) => {
	const { date, targetId } = cell;
	const { toast, showToast, dismissToast, openCell, cancelOpening, isUndoing } = useModal();
	const { isPending, commit } = write;
	const today = useToday();
	const target = visibleTargets(useCurrentProtocol()).find((t) => t.id === targetId);
	const entries = useDayEntries(date);
	if (!target) return null; // hidden or removed, here or on another device
	const cellName = `${target.name}, ${fromLocalDate(date).toDateString()}`;

	// Writes the change, and then takes the next step. A failure shows the alert, and the bar stays as it is
	const act = (change: (entry: EntryData) => EntryData | null, isUndoable = false) => {
		// Edit may still be reading the cell, and would open what was there before this write
		cancelOpening();
		return commit(async () => {
			const result = await updateEntry(date, targetId, change);
			setView("actions");
			if (result.status !== "written") return;
			if (isUndoable)
				showToast({
					...cell,
					text: `Set to done: ${cellName}.`,
					undo: [{ date, targetId, entry: result.replaced ?? null, stamp: result.stamp }],
				});
			// The Undo of an earlier write is no longer possible
			else if (toast && isCellOf(toast, cell)) dismissToast(toast);
		});
	};

	// As the modal's Delete (M-17)
	const clear = () => {
		cancelOpening();
		return commit(async () => {
			const deletion = await deleteEntry(date, targetId);
			if (deletion)
				showToast({
					...cell,
					text: deletedSummary(target, deletion.entry),
					undo: [{ date, targetId, ...deletion }],
				});
		});
	};

	return (
		<QuickBar
			day={dayFrom(date, today)}
			target={target}
			cellName={cellName}
			isLoading={!entries}
			entry={entries?.find((entry) => entry.targetId === targetId)}
			view={view}
			setView={setView}
			isPending={isPending || isUndoing}
			clear={clear}
			move={() => transfer("move")}
			duplicate={() => transfer("duplicate")}
			edit={() => openCell(cell)}
			setDone={() => act(markAllDone, true)}
			setLevel={(level) => act((entry) => withLevel(entry, level))}
			addLine={(line) => act((entry) => withLine(entry, line))}
		/>
	);
};

export default QuickBarContainer;
