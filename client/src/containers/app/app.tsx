import { useAuth } from "@/contexts/auth";
import { useMode } from "@/data/meta";

import { Button, Text } from "@/components";
import Header from "@/components/header";
import Alert from "@/containers/alert";
import { Guarded } from "@/containers/guards";
import Modal from "@/containers/modal";
import { AppRoutes, routes } from "@/routes";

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
			<Button text="Try again" handler={retry} />
		</div>
	</header>
);

// The header, the routes (the start guard reads the mode too) and, in Modal, the open menu each have an error boundary
// of their own, so a failed live read in one leaves the others working. The outer one catches whatever is left (A-4).
const App = () => (
	<div className="app">
		<Guarded>
			<Guarded fallback={brokenHeader}>
				<AppHeader />
			</Guarded>
			<Alert />
			<main>
				<Guarded>
					<AppRoutes />
				</Guarded>
				<Modal />
			</main>
		</Guarded>
	</div>
);

export default App;
