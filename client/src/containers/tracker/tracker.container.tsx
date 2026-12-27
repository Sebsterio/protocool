import { useModal } from "@/contexts/modal";
import type { CellRef } from "@/contexts/modal";
import { useAppearance } from "@/data/appearance";
import { memo, useCallback, useLayoutEffect, useMemo } from "react";

import { PickBanner, QuickBar, ReplaceConfirm, SyncStatus } from "./components";
import TrackerPage from "./tracker.page";
import { trackerSizes, useIsWide, useSelectedLines } from "./tracker.sizes";
import { usePressFunctions } from "./use-press-functions";
import { useSelection } from "./use-selection";
import { useTransfer } from "./use-transfer";
import { WelcomeToast } from "./welcome-toast";

// The container renders on every change of the modal and the toast; the grid needn't
const Page = memo(TrackerPage);

const TrackerPageContainer = () => {
	const {
		trackerSkin,
		trackerScale,
		cellHeight,
		targetsExpanded,
		secondPress,
		longPress,
		longPressSelected,
	} = useAppearance();
	const isWide = useIsWide();
	const sizes = useMemo(
		() => trackerSizes(trackerScale, cellHeight, trackerSkin, isWide),
		[trackerScale, cellHeight, trackerSkin, isWide]
	);
	const selectedLines = useSelectedLines(sizes);
	// While a quick write runs, the cell stays selected, as an editor stays open (ADR 0034, section 4)
	const { cancelOpening, isUndoing, quickWrite, view, toast } = useModal();
	const {
		selected,
		isSelected,
		select,
		openNote,
		pressCell,
		moveSelection,
		quickView,
		setQuickView,
	} = useSelection(quickWrite.isPending);
	const transfer = useTransfer({ write: quickWrite, select, isSelected });
	const { pickCell, start: startTransfer } = transfer;
	const runFunction = usePressFunctions({ write: quickWrite, startTransfer, openNote });
	const pressOrSelect = useCallback(
		(cell: CellRef) => {
			if (pickCell(cell) || pressCell(cell)) return;
			if (secondPress === "deselect") select(null);
			else runFunction(secondPress, cell);
		},
		[pickCell, pressCell, secondPress, select, runFunction]
	);
	const longPressCell = useCallback(
		(cell: CellRef) => runFunction(isSelected(cell) ? longPressSelected : longPress, cell),
		[runFunction, isSelected, longPress, longPressSelected]
	);
	const current = transfer.transfer;
	const isWriting = isUndoing || quickWrite.isPending;
	// A cell whose entry is still being read must not open over another page. A layout effect, so that its cleanup runs
	// as the Tracker leaves and not some time after
	useLayoutEffect(() => cancelOpening, [cancelOpening]);
	return (
		<>
			<Page
				key={`${trackerSkin} ${trackerScale}`} // drawn anew, with today in the middle
				sizes={sizes}
				hasTitle={trackerSkin === "vivid"}
				targetsExpanded={targetsExpanded}
				selectedLines={selectedLines}
				selected={selected}
				pressCell={pressOrSelect}
				longPressCell={longPressCell}
				moveSelection={moveSelection}
				isPickingDate={!!current}
				pickRow={current?.kind === "move" ? current.source.targetId : null}
				pickSource={current?.source ?? null}
				previewOf={transfer.previewOf}
			/>
			{selected && (
				<QuickBar
					cell={selected}
					view={quickView}
					setView={setQuickView}
					write={quickWrite}
					transfer={(kind) => startTransfer(kind, selected)}
					setDone={() => runFunction("doneAll", selected)}
					close={() => select(null)}
				/>
			)}
			<SyncStatus />
			<WelcomeToast blocked={!!selected || !!current || !!toast || view.mode !== "closed"} />
			{current && !current.confirming && (
				<PickBanner
					text={current.kind === "move" ? "Pick a day to move to" : "Pick a day to copy to"}
					onCancel={transfer.cancel}
					isPending={isWriting}
				/>
			)}
			{current?.confirming && (
				<ReplaceConfirm
					// A new dialog per version, so a second question is announced like the first, with the focus on Cancel again
					key={current.confirming.stamp?.hlc}
					cell={current.confirming}
					action={current.kind}
					isAgain={current.isAgain}
					onReplace={transfer.confirmReplace}
					onCancel={transfer.cancelReplace}
					isPending={isWriting}
				/>
			)}
		</>
	);
};

export default TrackerPageContainer;
