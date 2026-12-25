import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router";

import { afterDialogStep } from "@/containers/modal/components";

/**
 * Leaves the Account page for the Tracker, once the user has logged in or chosen guest mode there (A-30). The start page
 * shows the same choices at every address (A-1): one that leads to another page keeps it.
 */
export const useGoToTracker = () => {
	const navigate = useNavigate();
	const { pathname } = useLocation();
	return useCallback(() => {
		if (pathname === "/account") afterDialogStep(() => navigate("/", { replace: true }));
	}, [navigate, pathname]);
};
