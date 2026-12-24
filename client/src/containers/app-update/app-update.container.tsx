import { useSyncExternalStore } from "react";

import { acceptUpdate, dismissUpdate, updateStore } from "@/utils/service-worker";

import AppUpdate from "./app-update";

// Offers a new version of the app (A-17). It reads nothing else, so that it works when the rest of the app doesn't: a new
// version may be what helps
const AppUpdateContainer = () => {
	const isReady = useSyncExternalStore(updateStore.subscribe, updateStore.getSnapshot);
	const dismiss = () => {
		// The button goes with the bar, which is outside `main`: from <body>, Tab would start over
		document.querySelector("main")?.focus();
		dismissUpdate();
	};
	return <AppUpdate isReady={isReady} reload={() => acceptUpdate()} dismiss={dismiss} />;
};

export default AppUpdateContainer;
