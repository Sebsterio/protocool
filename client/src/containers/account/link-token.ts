import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router";

/** The token in the address of a link from an email. It is in the fragment, which the browser doesn't send anywhere. */
export const useLinkToken = () => new URLSearchParams(useLocation().hash.slice(1)).get("token");

/** Goes to the Account page, unless the user has left this page by then: they stay where they are, with their edits. */
export const useGoToAccount = () => {
	const navigate = useNavigate();
	const isHere = useRef(false);
	useEffect(() => {
		isHere.current = true;
		return () => {
			isHere.current = false;
		};
	}, []);
	return useCallback(() => {
		if (isHere.current) void navigate("/account", { replace: true });
	}, [navigate]);
};
