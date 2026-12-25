import { useReport } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { DeviceBoundary } from "@/contexts/device";
import { ModalProvider } from "@/contexts/modal";
import { removeLegacyStorage } from "@/data/local-data";
import { ensureStarter } from "@/data/protocols";
import { startSync } from "@/sync/sync-service";
import { useEffect } from "react";

import { preloadPages } from "@/containers/pages";

import App from "./app";
import DataUnopened from "./data-unopened";

// Startup: drop what the old (Redux) app left in localStorage, make sure there is a protocol, start the sync service,
// which stays idle until the user is signed in, and load the other pages. What the user sees starts over when the
// device's data is replaced (`DeviceBoundary`); this work, the router, the session and the alert don't.
const AppContainer = () => {
	const { userId, refresh, isLoading } = useAuth();
	const report = useReport();

	useEffect(() => {
		removeLegacyStorage();
		report(() => ensureStarter());
	}, [report]);

	useEffect(() => startSync({ userId, onUnauthorized: refresh }), [userId, refresh]);

	// After the session lookup, which would otherwise wait for a free connection
	useEffect(() => {
		if (!isLoading) preloadPages();
	}, [isLoading]);

	return (
		<DeviceBoundary unopened={(error) => <DataUnopened error={error} />}>
			<ModalProvider>
				<App />
			</ModalProvider>
		</DeviceBoundary>
	);
};

export default AppContainer;
