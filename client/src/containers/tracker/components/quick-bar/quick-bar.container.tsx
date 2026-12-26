import type { Commit } from "@/contexts/alert";
import { isCellOf, useModal } from "@/contexts/modal";
import type { CellRef, TransferKind } from "@/contexts/modal";
import { deleteEntry, updateEntry, useDayEntries } from "@/data/entries";
import type { WriteResult } from "@/data/entries";
import { useCurrentProtocol } from "@/data/protocols";
import type { EntryData } from "@app/shared";
import { useEffect } from "react";

import {
	dayFrom,
	deletedSummary,
	savedSummary,
	shortCellName,
} from "@/containers/entry-modal/entry-modal.utils";
import { fromLocalDate } from "@/utils/date";
import { findTrackerCell } from "@/utils/tracker-cell";

import { useIsWide } from "../../tracker.sizes";
import { visibleTargets } from "../../tracker.utils";
import type { QuickView } from "../../use-selection";
import { useToday } from "../../use-today";

import { NoteBoxContainer } from "./note-box.container";
import QuickBar from "./quick-bar";
import { withLevel, withLine } from "./quick-bar.utils";

interface QuickBarContainerProps {
	/** Starts the pick of where the cell's entry goes (D-7, D-8). */
	transfer: (kind: TransferKind) => void;
	/** The selected cell. */
	cell: CellRef;
	view: QuickView;
	setView: (view: QuickView) => void;
	/** Sets everything in its entry to done (Q-7). */
	setDone: () => void;
	/** Deselects the cell (Q-14). */
	close: () => void;
	/** Its writes, which the selection waits for. */
	write: Commit;
}

const QuickBarContainer = ({
	cell,
	view,
	setView,
	setDone,
	close,
	write,
	transfer,
}: QuickBarContainerProps) => {
	const { date, targetId } = cell;
	const { toast, showToast, recordStep, dismissToast, openCell, cancelOpening, isUndoing } =
		useModal();
	const { isPending, commit } = write;
	const today = useToday();
	const isWide = useIsWide();
	useEffect(() => {
		// There is no second view on a wide screen, such as a phone that was turned (Q-6)
		if (isWide && view === "more") setView("actions");
	}, [isWide, view, setView]);
	const target = visibleTargets(useCurrentProtocol()).find((t) => t.id === targetId);
	const entries = useDayEntries(date);
	const entry = entries?.find((e) => e.targetId === targetId);
	if (!target) return null; // hidden or removed, here or on another device
	const cellName = `${target.name}, ${fromLocalDate(date).toDateString()}`;

	const undone = shortCellName(target, date);
	const leaveView = (result?: WriteResult) => {
		setView("actions");
		if (result?.status !== "written") return;
		// The change shows in the cell, so there is no toast (M-33)
		recordStep({
			...cell,
			text: savedSummary(target, date),
			undo: [{ date, targetId, entry: result.replaced ?? null, stamp: result.stamp }],
			undone,
		});
		// The Undo of an earlier write is no longer possible
		if (toast && isCellOf(toast, cell)) dismissToast(toast);
	};

	// Writes the change, and then takes the next step. A failure shows the alert, and the bar stays as it is
	const act = (change: (entry: EntryData) => EntryData | null) => {
		// Edit may still be reading the cell, and would open what was there before this write
		cancelOpening();
		return commit(async () => {
			leaveView(await updateEntry(date, targetId, change));
		});
	};

	// Deletes the entry (M-17). When it is already gone, there is nothing to say
	const clear = () => {
		cancelOpening();
		return commit(async () => {
			const deletion = await deleteEntry(date, targetId);
			setView("actions"); // from a phone's second view (Q-6)
			if (deletion)
				showToast({
					...cell,
					text: deletedSummary(target, deletion.entry),
					undo: [{ date, targetId, ...deletion }],
					undone,
				});
		});
	};

	return (
		<QuickBar
			day={dayFrom(date, today)}
			target={target}
			cellName={cellName}
			isLoading={!entries}
			entry={entry}
			noteBox={
				<NoteBoxContainer
					key={`${date} ${targetId}`} // Note on another cell starts from that cell's note
					cell={cell}
					targetName={target.name}
					note={entry?.notes ?? ""}
					write={write}
					onSaved={leaveView}
					onBack={() => setView("actions")}
				/>
			}
			focusCell={() => {
				const button = findTrackerCell(date, targetId);
				if (button instanceof HTMLElement) button.focus({ preventScroll: true });
			}}
			view={view}
			setView={setView}
			isWide={isWide}
			isPending={isPending || isUndoing}
			clear={clear}
			move={() => transfer("move")}
			duplicate={() => transfer("duplicate")}
			edit={() => openCell(cell)}
			setDone={setDone}
			setLevel={(level) => act((entry) => withLevel(entry, level))}
			addLine={(line) => act((entry) => withLine(entry, line))}
			close={close}
		/>
	);
};

export default QuickBarContainer;
