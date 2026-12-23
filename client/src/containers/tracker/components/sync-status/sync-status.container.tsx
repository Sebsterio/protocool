import { useAuth } from "@/contexts/auth";
import { useMode } from "@/data/meta";
import { syncNow, useSyncStatus } from "@/sync/sync-service";

import { syncState } from "./sync-state";
import SyncStatus from "./sync-status";

const SyncStatusContainer = () => {
	const { user, isLoading, refresh } = useAuth();
	const mode = useMode();
	const { status, pending, rejected } = useSyncStatus();
	// Until both are known, any state would be a guess
	if (!mode || (isLoading && mode !== "guest")) return null;
	const state = syncState({
		isGuest: mode === "guest",
		isSignedIn: !!user,
		status,
		pending,
		rejected,
	});
	// Without a user there is nobody to sync for: look the session up again, which also starts a sync when it finds one
	return <SyncStatus state={state} onSync={user ? syncNow : refresh} />;
};

export default SyncStatusContainer;
