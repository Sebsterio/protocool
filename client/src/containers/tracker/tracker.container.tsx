import { useModal } from "@/contexts/modal";
import { useAppearance } from "@/data/appearance";
import { memo, useLayoutEffect, useMemo } from "react";

import { PickBanner, ReplaceConfirm, SyncStatus } from "./components";
import TrackerPage from "./tracker.page";
import { trackerSizes } from "./tracker.sizes";
import { useDuplicate } from "./use-duplicate";

// The container renders on every change of the modal and the toast; the grid needn't
const Page = memo(TrackerPage);

const TrackerPageContainer = () => {
	const { trackerScale, cellHeight, targetsExpanded } = useAppearance();
	const sizes = useMemo(() => trackerSizes(trackerScale, cellHeight), [trackerScale, cellHeight]);
	const { cancelOpening, isUndoing } = useModal();
	const { pick, handleCell, cancelPicking, confirmReplace, cancelReplace } = useDuplicate();
	// A cell whose entry is still being read must not open over another page. A layout effect, so that its cleanup runs
	// as the Tracker leaves and not some time after
	useLayoutEffect(() => cancelOpening, [cancelOpening]);
	return (
		<>
			<Page
				key={trackerScale} // drawn anew, with today in the middle
				sizes={sizes}
				targetsExpanded={targetsExpanded}
				openCell={handleCell}
				isPickingDate={!!pick}
			/>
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
