import { useModal } from "@/contexts/modal";
import type { CellRef } from "@/contexts/modal";
import { useAppearance } from "@/data/appearance";
import { memo, useCallback, useLayoutEffect, useMemo } from "react";

import { PickBanner, QuickBar, ReplaceConfirm, SyncStatus } from "./components";
import TrackerPage from "./tracker.page";
import { trackerSizes, useSelectedLines } from "./tracker.sizes";
import { isSameCell } from "./tracker.utils";
import { useDuplicate } from "./use-duplicate";
import { useSelection } from "./use-selection";

// The container renders on every change of the modal and the toast; the grid needn't
const Page = memo(TrackerPage);

const TrackerPageContainer = () => {
	const { trackerScale, cellHeight, targetsExpanded } = useAppearance();
	const sizes = useMemo(() => trackerSizes(trackerScale, cellHeight), [trackerScale, cellHeight]);
	const selectedLines = useSelectedLines(sizes);
	const { cancelOpening, isUndoing, showToast } = useModal();
	const { selected, pressCell, leaveCell, quickView, setQuickView } = useSelection();
	const { pick, handleCell, cancelPicking, confirmReplace, cancelReplace } =
		useDuplicate(pressCell);
	// A cell whose entry is still being read must not open over another page. A layout effect, so that its cleanup runs
	// as the Tracker leaves and not some time after
	useLayoutEffect(() => cancelOpening, [cancelOpening]);
	// For development: what a long press does becomes a setting later (T-14)
	const longPressCell = useCallback(
		(cell: CellRef) => {
			const which = selected && isSameCell(selected, cell) ? "the selected cell" : "another cell";
			showToast({ ...cell, text: `Long press on ${which}` });
		},
		[selected, showToast]
	);
	return (
		<>
			<Page
				key={trackerScale} // drawn anew, with today in the middle
				sizes={sizes}
				targetsExpanded={targetsExpanded}
				selectedLines={selectedLines}
				selected={selected}
				pressCell={handleCell}
				longPressCell={longPressCell}
				leaveCell={leaveCell}
				isPickingDate={!!pick}
			/>
			{selected && (
				<QuickBar
					key={`${selected.date}:${selected.targetId}`}
					cell={selected}
					view={quickView}
					setView={setQuickView}
				/>
			)}
			<SyncStatus />
			{pick?.mode === "picking" && <PickBanner onCancel={cancelPicking} isPending={isUndoing} />}
			{pick?.mode === "confirming" && (
				<ReplaceConfirm
					cell={pick.destination}
					onContinue={confirmReplace}
					onCancel={cancelReplace}
					isPending={isUndoing}
				/>
			)}
		</>
	);
};

export default TrackerPageContainer;
