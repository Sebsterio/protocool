import { useSyncStatus } from "@/sync/sync-service";
import { useEffect, useSyncExternalStore } from "react";

import { acceptUpdate, checkForUpdate, dismissUpdate, updateStore } from "@/utils/service-worker";

import AppUpdate from "./app-update";

// Offers a new version of the app (A-17)
const AppUpdateContainer = () => {
	const isReady = useSyncExternalStore(updateStore.subscribe, updateStore.getSnapshot);
	const { status } = useSyncStatus();

	// The server may refuse what this version sends, and only a new one can help
	useEffect(() => {
		if (status === "error") checkForUpdate();
	}, [status]);

	return <AppUpdate isReady={isReady} reload={() => acceptUpdate()} dismiss={dismissUpdate} />;
};

export default AppUpdateContainer;
