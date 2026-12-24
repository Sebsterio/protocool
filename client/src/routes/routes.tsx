import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";

import type { NavRoute } from "@/components/header";
import { lazyPage } from "@/components/lazy-page";
import { Guarded, RequireStart } from "@/containers/guards";
import NotFound from "@/containers/not-found";
import Tracker from "@/containers/tracker";

import accountIcon from "@/assets/icons/nav/account.svg";
import settingsIcon from "@/assets/icons/nav/options.svg";
import protocolsIcon from "@/assets/icons/nav/protocols.svg";
import statisticsIcon from "@/assets/icons/nav/statistics.svg";
import trackerIcon from "@/assets/icons/nav/tracker.svg";

// The Tracker, where the app opens, comes with the first load; every other page is loaded when it is opened (ADR 0031)
const Account = lazyPage(() => import("@/containers/account"));
const ProtocolMenu = lazyPage(() => import("@/containers/protocol-menu"));
const Protocols = lazyPage(() => import("@/containers/protocols"));
const Settings = lazyPage(() => import("@/containers/settings"));
const Statistics = lazyPage(() => import("@/containers/statistics"));

// Nav bar entries (the Header renders these)
export const routes: NavRoute[] = [
	{ path: "/", name: "Tracker", inNavBar: true, icon: trackerIcon },
	{ path: "/protocols", name: "Protocols", inNavBar: true, icon: protocolsIcon },
	{ path: "/statistics", name: "Statistics", inNavBar: true, icon: statisticsIcon },
	{ path: "/account", name: "Account", inNavBar: true, icon: accountIcon },
	{ path: "/settings", name: "Settings", inNavBar: true, icon: settingsIcon },
];

const page = (element: ReactNode) => <Guarded>{element}</Guarded>;

// The route table. Every route sits under the start guard (RequireStart). Routes that need an account (RequireAccount,
// a layout route in containers/guards) would go in a nested <Route element={<RequireAccount />}>; none does yet, because
// publishing is a button, not a route.
export const AppRoutes = () => (
	<Routes>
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
