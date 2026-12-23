import { useReport } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { DeviceBoundary } from "@/contexts/device";
import { ModalProvider } from "@/contexts/modal";
import { removeLegacyStorage } from "@/data/local-data";
import { ensureStarter } from "@/data/protocols";
import { startSync } from "@/sync/sync-service";
import { useEffect } from "react";

import App from "./app";

// Startup: drop what the old (Redux) app left in localStorage, make sure there is a protocol, and start the sync
// service, which stays idle until the user is signed in. What the user sees starts over when the device's data is
// replaced (`DeviceBoundary`); this work, the router, the session and the alert don't.
const AppContainer = () => {
	const { userId, refresh } = useAuth();
	const report = useReport();

	useEffect(() => {
		removeLegacyStorage();
		report(() => ensureStarter());
	}, [report]);

	useEffect(() => startSync({ userId, onUnauthorized: refresh }), [userId, refresh]);

	return (
		<DeviceBoundary>
			<ModalProvider>
				<App />
			</ModalProvider>
		</DeviceBoundary>
	);
};

export default AppContainer;
