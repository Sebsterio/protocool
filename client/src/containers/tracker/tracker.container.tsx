import { useModal } from "@/contexts/modal";
import { memo, useLayoutEffect } from "react";

import TrackerPage from "./tracker.page";

// The container renders on every change of the modal and the toast; the grid needn't
const Page = memo(TrackerPage);

const TrackerPageContainer = () => {
	const { cancelOpening } = useModal();
	// A cell whose entry is still being read must not open over another page. A layout effect, so that its cleanup runs
	// as the Tracker leaves and not some time after
	useLayoutEffect(() => cancelOpening, [cancelOpening]);
	return <Page cellSize={90} />;
};

export default TrackerPageContainer;
