import { useSyncStatus } from "@/sync/sync-service";
import { useEffect } from "react";

import { checkForUpdate } from "@/utils/service-worker";

// Looks for a new version whenever a sync fails or the server refuses changes (A-17): the server may no longer take what
// this version sends, and then only a new one helps
export const UpdateCheck = () => {
	const { status, rejected } = useSyncStatus();
	useEffect(() => {
		if (status === "error") checkForUpdate();
	}, [status]);
	useEffect(() => {
		if (rejected > 0) checkForUpdate();
	}, [rejected]);
	return null;
};
