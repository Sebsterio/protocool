import { useAuth } from "@/contexts/auth";
import { useMode } from "@/data/meta";
import { useEffect } from "react";

import { Button, Text } from "@/components";
import Header from "@/components/header";
import Alert from "@/containers/alert";
import AppUpdate, { UpdateCheck } from "@/containers/app-update";
import { Guarded } from "@/containers/guards";
import Modal from "@/containers/modal";
import { AppRoutes, routes } from "@/routes";
import { watchLostFocus } from "@/utils/focus";

import "./app.scss";

const AppHeader = () => {
	const { user } = useAuth();
	const mode = useMode();
	return user || mode ? <Header routes={routes} /> : null;
};

const brokenHeader = (retry: () => void) => (
	<header className="header">
		<div className="header__wrap">
			<Text>The navigation failed to load.</Text>
			<Button primary text="Try again" handler={retry} />
		</div>
	</header>
);

// The header, the routes (the start guard reads the mode too) and, in Modal, the open menu each have an error boundary
// of their own, so a failed live read in one leaves the others working. The outer one catches whatever is left (A-4).
// An open dialog makes the `data-page` parts inert (A-8), the update bar's buttons too: the alert and the toast stay
// usable. `main` takes the focus
// when the element that had it is gone and nothing nearer can.
const App = () => {
	useEffect(() => watchLostFocus(), []);
	// index.html's message for a start that fails. Its style hides it already, if that loaded. It may be
	// needed again if all of the app breaks
	useEffect(() => {
		const message = document.querySelector<HTMLElement>(".start-problem--late");
		if (!message) return;
		message.hidden = true;
		return () => void (message.hidden = false);
	}, []);
	return (
		<div className="app">
			<Guarded>
				<div data-page>
					<Guarded fallback={brokenHeader}>
						<AppHeader />
					</Guarded>
				</div>
				<Guarded fallback={() => null}>
					<AppUpdate />
				</Guarded>
				<Guarded fallback={() => null}>
					<UpdateCheck />
				</Guarded>
				<Alert />
				<main data-page tabIndex={-1}>
					<Guarded>
						<AppRoutes />
					</Guarded>
				</main>
				<Modal />
			</Guarded>
		</div>
	);
};

export default App;
