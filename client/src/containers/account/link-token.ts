import { useLocation } from "react-router";

/** The token in the address of a link from an email. It is in the fragment, which the browser doesn't send anywhere. */
export const useLinkToken = () => new URLSearchParams(useLocation().hash.slice(1)).get("token");
