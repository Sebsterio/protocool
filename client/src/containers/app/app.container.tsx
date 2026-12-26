import { useReport } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { DeviceBoundary } from "@/contexts/device";
import { ModalProvider } from "@/contexts/modal";
import { removeLegacyStorage } from "@/data/local-data";
import { ensureStarter } from "@/data/protocols";
import { recoverUnsaved } from "@/data/unsaved-edits";
import { startSync, syncNow } from "@/sync/sync-service";
import { useEffect } from "react";

import { preloadPages } from "@/containers/pages";

import App from "./app";
import DataUnopened from "./data-unopened";
import DataWaiting from "./data-waiting";

// Startup: drop what the old (Redux) app left in localStorage, store what the last page couldn't (#437), make sure there is a protocol, start the sync service,
// which stays idle until the user is signed in, and load the other pages. What the user sees starts over when the
// device's data is replaced (`DeviceBoundary`); this work, the router, the session and the alert don't.
const AppContainer = () => {
	const { userId, refresh, isLoading } = useAuth();
	const report = useReport();

	useEffect(() => {
		removeLegacyStorage();
		// Before the first sync, which can bring newer versions. On a failure they stay for the next start
		recoverUnsaved().catch(() => undefined);
		report(() => ensureStarter());
	}, [report]);

	useEffect(() => {
		let restartedAt = -Infinity;
		let restart: ReturnType<typeof setTimeout> | undefined;
		let isStopped = false;
		const onUnauthorized = async () => {
			const refused = userId();
			await refresh();
			if (isStopped) return;
			// Still the same user: the request had an old cookie, from before a new password (#423). At most once a minute, in
			// case the server goes on refusing
			clearTimeout(restart);
			const wait = Math.max(0, restartedAt + 60_000 - performance.now());
			restart = setTimeout(() => {
				if (!refused || userId() !== refused) return;
				restartedAt = performance.now();
				void syncNow();
			}, wait);
		};
		const stop = startSync({ userId, onUnauthorized: () => void onUnauthorized() });
		return () => {
			isStopped = true;
			clearTimeout(restart);
			stop();
		};
	}, [userId, refresh]);

	// After the session lookup, which would otherwise wait for a free connection
	useEffect(() => {
		if (!isLoading) preloadPages();
	}, [isLoading]);

	return (
		<DeviceBoundary unopened={(error) => <DataUnopened error={error} />} waiting={<DataWaiting />}>
			<ModalProvider>
				<App />
			</ModalProvider>
		</DeviceBoundary>
	);
};

export default AppContainer;
