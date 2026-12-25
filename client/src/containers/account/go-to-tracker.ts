import { useCallback, useLayoutEffect } from "react";
import { useLocation, useNavigate } from "react-router";

import { afterDialogStep } from "@/containers/modal/components";

/**
 * A log in, or the choice of guest mode, on the Account page leads to the Tracker (A-30). It can end after the user has
 * gone to another page, and when it clears the device for another account, the page itself starts over meanwhile
 * (`DeviceBoundary`). So it is kept here, by the history entry that it was made at, for the page that is there by then.
 */
let madeAt: string | null = null;
let follow: (() => void) | undefined;

/** How long a page that starts over can take. After that, whoever comes back to the page stays there. */
const STARTS_OVER_MS = 1000;

const arrive = (key: string) => {
	madeAt = key;
	follow?.();
	setTimeout(() => {
		if (madeAt === key) madeAt = null;
	}, STARTS_OVER_MS);
};

/** Call it as the user makes the choice, and its result once that has succeeded. */
export const useArrival = () => {
	const { key } = useLocation();
	return useCallback(() => () => arrive(key), [key]);
};

/**
 * For the Account page. The start page shows the same choices at every address (A-1): one that leads to another page
 * keeps it.
 */
export const useGoToTracker = () => {
	const navigate = useNavigate();
	const { key, pathname } = useLocation();
	useLayoutEffect(() => {
		const go = () => {
			if (madeAt === null) return;
			const isHere = madeAt === key && pathname === "/account";
			madeAt = null;
			if (isHere) afterDialogStep(() => navigate("/", { replace: true }));
		};
		follow = go;
		go();
		return () => {
			if (follow === go) follow = undefined;
		};
	}, [key, pathname, navigate]);
};
