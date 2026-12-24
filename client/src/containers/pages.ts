import { lazyPage } from "@/components/lazy-page";

// The Tracker, where the app opens, comes with the first load; the code of every other page is loaded apart (ADR 0031)
export const Account = lazyPage(() => import("@/containers/account"));
export const ProtocolMenu = lazyPage(() => import("@/containers/protocol-menu"));
export const Protocols = lazyPage(() => import("@/containers/protocols"));
export const Settings = lazyPage(() => import("@/containers/settings"));
export const Statistics = lazyPage(() => import("@/containers/statistics"));

/** Loads every page once the app has started, so that opening one doesn't wait for the network. */
export const preloadPages = () => {
	for (const page of [Account, ProtocolMenu, Protocols, Settings, Statistics]) page.preload();
};
