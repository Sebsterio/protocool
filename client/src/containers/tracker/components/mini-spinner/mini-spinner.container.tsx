import { useMode } from "@/data/meta";
import { useSyncStatus } from "@/sync/sync-service";

import MiniSpinner from "./mini-spinner.component";

const MiniSpinnerContainer = () => {
	const mode = useMode();
	const { status, pending, rejected } = useSyncStatus();
	return (
		<MiniSpinner
			isLogSyncing={status === "syncing"}
			isLogSynced={status === "idle" && pending === 0}
			isGuest={mode === "guest"}
			rejected={rejected}
		/>
	);
};

export default MiniSpinnerContainer;
