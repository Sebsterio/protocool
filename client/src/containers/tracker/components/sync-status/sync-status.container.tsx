import { useAuth } from "@/contexts/auth";
import { useMode } from "@/data/meta";
import { syncNow, useSyncStatus } from "@/sync/sync-service";

import { syncState } from "./sync-state";
import SyncStatus from "./sync-status";

const SyncStatusContainer = () => {
	const { user, isLoading, refresh } = useAuth();
	const mode = useMode();
	const { status, isStopped, hasFailed, isLoaded, pending, rejected } = useSyncStatus();
	// Until all is known, any state would be a guess
	if (!mode || !isLoaded || (isLoading && mode !== "guest")) return null;
	const state = syncState({
		isGuest: mode === "guest",
		isSignedIn: !!user,
		isStopped,
		isRunning: status === "syncing",
		hasFailed,
		pending,
		rejected,
	});
	const sync = async () => {
		// Without a user there is nobody to sync for: look the session up again first
		if (!user) await refresh();
		await syncNow();
	};
	return <SyncStatus state={state} onSync={sync} />;
};

export default SyncStatusContainer;
