import { lazyPage } from "@/components/lazy-page";

// The Tracker, where the app opens, and the not-found page come with the first load; every other page is loaded apart
// (ADR 0031)
export const Account = lazyPage(() => import("@/containers/account"));
export const ConfirmEmail = lazyPage(() => import("@/containers/account/confirm-email"));
export const ResetPassword = lazyPage(() => import("@/containers/account/reset-password"));
export const Privacy = lazyPage(() => import("@/containers/privacy"));
export const ProtocolMenu = lazyPage(() => import("@/containers/protocol-menu"));
export const Protocols = lazyPage(() => import("@/containers/protocols"));
export const Settings = lazyPage(() => import("@/containers/settings"));
export const Statistics = lazyPage(() => import("@/containers/statistics"));
/** The Entry modal's content. The quick bar shares some of its parts, which stay in the first load. */
export const EntryModal = lazyPage(() => import("@/containers/entry-modal"));
/** The target editor, in a dialog. The target library sorts its icons (P-26), and is too much for the first load. */
export const ProtocolTargetMenu = lazyPage(() => import("@/containers/protocol-target-menu"));

/**
 * Loads every page, so that opening one doesn't wait for the network. A tab on an old version needs them too: their files
 * are gone once a new version has replaced it (A-17).
 */
export const preloadPages = () => {
	// The Entry modal first: it is what the Tracker opens
	for (const page of [
		EntryModal,
		Account,
		ProtocolMenu,
		ProtocolTargetMenu,
		Protocols,
		Settings,
		Statistics,
		ConfirmEmail,
		ResetPassword,
		Privacy,
	])
		page.preload();
};

/** Stores the edits that an earlier page left behind, which is rare. If this fails, they stay for the next start. */
export const recoverEdits = () =>
	void import("@/data/recover-edits").then(
		({ recoverUnsaved }) => recoverUnsaved(),
		() => undefined
	);

/** The icons of the lazy styles (A-32), by body: the starter protocol's, and the rest. `icon-set.ts` loads what is needed. */
export const loadTargetIcons = {
	contour: {
		male: {
			starter: () => import("@/assets/icons/contour-male-starter"),
			rest: () => import("@/assets/icons/contour-male"),
		},
		female: {
			starter: () => import("@/assets/icons/contour-female-starter"),
			rest: () => import("@/assets/icons/contour-female"),
		},
	},
	silhouette: {
		male: {
			starter: () => import("@/assets/icons/silhouette-male-starter"),
			rest: () => import("@/assets/icons/silhouette-male"),
		},
		female: {
			starter: () => import("@/assets/icons/silhouette-female-starter"),
			rest: () => import("@/assets/icons/silhouette-female"),
		},
	},
	anatomic: {
		male: {
			starter: () => import("@/assets/icons/anatomic-male-starter"),
			rest: () => import("@/assets/icons/anatomic-male"),
		},
		female: {
			starter: () => import("@/assets/icons/anatomic-female-starter"),
			rest: () => import("@/assets/icons/anatomic-female"),
		},
	},
};
