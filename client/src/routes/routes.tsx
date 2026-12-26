import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";

import type { NavRoute } from "@/components/header";
import { Guarded, RequireStart } from "@/containers/guards";
import NotFound from "@/containers/not-found";
import {
	Account,
	ConfirmEmail,
	Privacy,
	ProtocolMenu,
	Protocols,
	ResetPassword,
	Settings,
	Statistics,
} from "@/containers/pages";
import Tracker from "@/containers/tracker";
import { PRIVACY_PATH } from "@/routes/paths";

import accountIcon from "@/assets/icons/nav/account.svg";
import settingsIcon from "@/assets/icons/nav/options.svg";
import protocolsIcon from "@/assets/icons/nav/protocols.svg";
import statisticsIcon from "@/assets/icons/nav/statistics.svg";
import trackerIcon from "@/assets/icons/nav/tracker.svg";

// Nav bar entries (the Header renders these)
export const routes: NavRoute[] = [
	{ path: "/", name: "Tracker", icon: trackerIcon },
	{ path: "/protocols", name: "Protocols", icon: protocolsIcon },
	{ path: "/statistics", name: "Statistics", icon: statisticsIcon },
	{ path: "/account", name: "Account", icon: accountIcon },
	{ path: "/settings", name: "Settings", icon: settingsIcon },
];

const page = (element: ReactNode) => <Guarded>{element}</Guarded>;

// The route table. Every route sits under the start guard (RequireStart), except the links in emails and the privacy
// policy, which work on a device that the app was never used on. None needs an account:
// publishing is a button, not a route.
export const AppRoutes = () => (
	<Routes>
		<Route path="/confirm-email" element={page(<ConfirmEmail />)} />
		<Route path="/reset-password" element={page(<ResetPassword />)} />
		<Route path={PRIVACY_PATH} element={page(<Privacy />)} />
		<Route element={<RequireStart />}>
			<Route path="/" element={page(<Tracker />)} />
			<Route path="/protocols">
				<Route index element={<Navigate replace to="/protocols/private" />} />
				<Route path=":list" element={page(<Protocols />)} />
				<Route path=":protocolId/edit" element={page(<ProtocolMenu />)} />
			</Route>
			<Route path="/statistics" element={page(<Statistics />)} />
			<Route path="/account" element={page(<Account />)} />
			<Route path="/settings" element={page(<Settings />)} />
			<Route path="/options" element={<Navigate replace to="/settings" />} />
			{/* Old link from before ids were in the URL */}
			<Route path="/edit-program" element={<Navigate replace to="/protocols/private" />} />
			<Route path="*" element={page(<NotFound />)} />
		</Route>
	</Routes>
);

export default routes;
