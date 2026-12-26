import { lazyPage } from "@/components/lazy-page";

// The Tracker, where the app opens, and the not-found page come with the first load; every other page is loaded apart
// (ADR 0031)
export const Account = lazyPage(() => import("@/containers/account"));
export const ProtocolMenu = lazyPage(() => import("@/containers/protocol-menu"));
export const Protocols = lazyPage(() => import("@/containers/protocols"));
export const Settings = lazyPage(() => import("@/containers/settings"));
export const Statistics = lazyPage(() => import("@/containers/statistics"));
/** The target editor, in a dialog. The target library sorts its icons (P-26), and is too much for the first load. */
export const ProtocolTargetMenu = lazyPage(() => import("@/containers/protocol-target-menu"));

/**
 * Loads every page, so that opening one doesn't wait for the network. A tab on an old version needs them too: their files
 * are gone once a new version has replaced it (A-17).
 */
export const preloadPages = () => {
	for (const page of [Account, ProtocolMenu, ProtocolTargetMenu, Protocols, Settings, Statistics])
		page.preload();
};

/** Stores the edits that an earlier page left behind, which is rare. If this fails, they stay for the next start. */
export const recoverEdits = () =>
	void import("@/data/recover-edits").then(
		({ recoverUnsaved }) => recoverUnsaved(),
		() => undefined
	);

/** Only the chosen style and body load into the app (A-32). The service worker caches all four for offline use. */
export const loadTargetIcons = {
	silhouette: {
		male: () => import("@/assets/icons/silhouette-male"),
		female: () => import("@/assets/icons/silhouette-female"),
	},
	anatomic: {
		male: () => import("@/assets/icons/anatomic-male"),
		female: () => import("@/assets/icons/anatomic-female"),
	},
};
