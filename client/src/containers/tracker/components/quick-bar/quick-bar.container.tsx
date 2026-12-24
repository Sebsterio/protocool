import { useCommit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import type { CellRef } from "@/contexts/modal";
import { updateEntry, useEntries } from "@/data/entries";
import { useCurrentProtocol } from "@/data/protocols";
import type { EntryData } from "@app/shared";

import { fromLocalDate } from "@/utils/date";

import { isSameCell, visibleTargets } from "../../tracker.utils";
import type { QuickView } from "../../use-selection";

import QuickBar from "./quick-bar";
import { markAllDone, withLevel, withLine } from "./quick-bar.utils";

interface QuickBarContainerProps {
	/** The selected cell. */
	cell: CellRef;
	view: QuickView;
	setView: (view: QuickView) => void;
}

const QuickBarContainer = ({ cell, view, setView }: QuickBarContainerProps) => {
	const { date, targetId } = cell;
	const { toast, showToast, dismissToast, isUndoing } = useModal();
	const { isPending, commit } = useCommit();
	const target = visibleTargets(useCurrentProtocol()).find((t) => t.id === targetId);
	const entries = useEntries(date, date);
	if (!target) return null; // hidden or removed, here or on another device
	const cellName = `${target.name}, ${fromLocalDate(date).toDateString()}`;

	// Writes the change, and then takes the next step. A failure shows the alert, and the bar stays as it is
	const act = (change: (entry: EntryData) => EntryData | null, isUndoable = false) =>
		commit(async () => {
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

	return (
		<QuickBar
			date={date}
			target={target}
			cellName={cellName}
			isLoading={!entries}
			entry={entries?.find((entry) => entry.targetId === targetId)}
			view={view}
			setView={setView}
			isPending={isPending || isUndoing}
			setDone={() => act(markAllDone, true)}
			setLevel={(level) => act((entry) => withLevel(entry, level))}
			addLine={(line) => act((entry) => withLine(entry, line))}
		/>
	);
};

export default QuickBarContainer;
