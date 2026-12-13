// Renders the app's UI the way it runs: the real providers (query client, alert, auth, modal) over the real Dexie
// database (fake-indexeddb, see setup.js), inside a MemoryRouter, with the Alert and the Modal next to the routes. The
// session lookup goes to MSW: `user` is who the session belongs to (null: nobody is signed in).
import { AlertProvider } from "@/contexts/alert";
import { AuthProvider, useAuth } from "@/contexts/auth";
import { ModalProvider } from "@/contexts/modal";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

import Alert from "@/containers/alert";
import App from "@/containers/app/app";
import Modal from "@/containers/modal";
import { AppRoutes } from "@/routes";

import { server } from "./server.js";

// Reports the current location to the test (`getPath()` returns "/pathname")
const probe = { path: "" };
const LocationProbe = () => {
	probe.path = useLocation().pathname;
	return null;
};
export const getPath = () => probe.path;

// Calls `loaded` once the auth provider has finished its first session lookup (and the joining it starts)
const AuthLoaded = ({ loaded }) => {
	const { isLoading } = useAuth();
	useEffect(() => {
		if (!isLoading) loaded();
	}, [isLoading, loaded]);
	return null;
};

const wrap = (url, children, loaded, { bare = false } = {}) => {
	const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return (
		<QueryClientProvider client={queryClient}>
			<AlertProvider>
				<AuthProvider>
					<AuthLoaded loaded={loaded} />
					<ModalProvider>
						<MemoryRouter useTransitions={false} initialEntries={Array.isArray(url) ? url : [url]}>
							{!bare && <Alert />}
							{children}
							{!bare && <Modal />}
							<LocationProbe />
						</MemoryRouter>
					</ModalProvider>
				</AuthProvider>
			</AlertProvider>
		</QueryClientProvider>
	);
};

// Answers the session lookup; resolves when the app has asked.
const answerSession = (user) => {
	let asked;
	const answered = new Promise((resolve) => (asked = resolve));
	server.use(
		http.get("*/api/auth/get-session", () => {
			asked();
			return HttpResponse.json(user ? { user, session: { id: "s1" } } : null);
		})
	);
	return answered;
};

// Waits for the session lookup, and for the auth provider to finish what it starts from it, so a test starts from a
// rendered app. The first database reads of the page are the test's own to wait for (findBy...).
const settle = async (answered, loaded) => {
	await answered;
	await loaded;
	await act(async () => {});
};

// Renders the real route table at `url`. Without a mode in the database the start guard would show the account page, so
// seed the mode first (seed.js: `startGuest()`, `startAccount()`); `start: false` leaves the database empty to test
// the guard itself.
export const renderApp = async (url = "/", { user = null } = {}) => {
	const answered = answerSession(user);
	const { promise: loaded, resolve } = Promise.withResolvers();
	const utils = render(wrap(url, <AppRoutes />, resolve));
	await settle(answered, loaded);
	return utils;
};

// Renders the whole app shell: the header, the alert, the routes and the modal, without the app's startup work.
export const renderShell = async (url = "/", { user = null } = {}) => {
	const answered = answerSession(user);
	const { promise: loaded, resolve } = Promise.withResolvers();
	const utils = render(wrap(url, <App />, resolve, { bare: true }));
	await settle(answered, loaded);
	return utils;
};

// Renders one component `ui` (a component function) at `url`, mounted on the route pattern `path` (default: the
// url itself), without the guards.
export const renderAt = async (ui, { url = "/", path = url, user = null } = {}) => {
	const Ui = ui;
	const answered = answerSession(user);
	const { promise: loaded, resolve } = Promise.withResolvers();
	const utils = render(
		wrap(
			url,
			<Routes>
				<Route path={path} element={<Ui />} />
			</Routes>,
			resolve
		)
	);
	await settle(answered, loaded);
	return utils;
};
