import { useAuth } from "@/contexts/auth";
import { useMode } from "@/data/meta";
import { Outlet } from "react-router";

import { lazyPage } from "@/components/lazy-page";
import Spinner from "@/components/spinner";

import { Guarded } from "./route-error-boundary";

const AccountPage = lazyPage(() => import("@/containers/account"));

// Start guard (layout route): a spinner while the session and the saved mode load, the child routes once the user has
// a session or has chosen a mode (account or guest), otherwise the start page (the account page) at whatever URL was
// opened.
const RequireStart = () => {
	const { user, isLoading } = useAuth();
	const mode = useMode();
	if (isLoading || mode === undefined) return <Spinner />;
	if (user || mode) return <Outlet />;
	return (
		<Guarded>
			<AccountPage />
		</Guarded>
	);
};

export default RequireStart;
