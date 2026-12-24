import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import type { CellRef } from "@/contexts/modal";
import { updateEntry, useDayEntries } from "@/data/entries";
import { useCurrentProtocol } from "@/data/protocols";
import type { EntryData } from "@app/shared";

import { dayFrom } from "@/containers/entry-modal/entry-modal.utils";
import { fromLocalDate } from "@/utils/date";

import { isSameCell, visibleTargets } from "../../tracker.utils";
import type { QuickView } from "../../use-selection";
import { useToday } from "../../use-today";

import QuickBar from "./quick-bar";
import { markAllDone, withLevel, withLine } from "./quick-bar.utils";

interface QuickBarContainerProps {
	/** The selected cell. */
	cell: CellRef;
	view: QuickView;
	setView: (view: QuickView) => void;
	/** Its writes, which the selection waits for. */
	write: Commit;
}

const QuickBarContainer = ({ cell, view, setView, write }: QuickBarContainerProps) => {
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
					undo: { entry: result.replaced ?? null, stamp: result.stamp },
				});
			// The Undo of an earlier write is no longer possible
			else if (toast && isSameCell(toast, cell)) dismissToast(toast);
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
			edit={() => openCell(cell)}
			setDone={() => act(markAllDone, true)}
			setLevel={(level) => act((entry) => withLevel(entry, level))}
			addLine={(line) => act((entry) => withLine(entry, line))}
		/>
	);
};

export default QuickBarContainer;
