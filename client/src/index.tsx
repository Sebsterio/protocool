import { AlertProvider } from "@/contexts/alert";
import { AuthProvider } from "@/contexts/auth";
import { startAppearance } from "@/data/appearance";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

import AppContainer from "@/containers/app";
import { startDialogHistory } from "@/containers/modal/components";
import { watchInstall } from "@/utils/install";
import { startServiceWorker } from "@/utils/service-worker";

import "@/style/global/index.scss";
import "@/style/tokens.css";

startAppearance();

// The public library is the only server data besides the sync; it is fetched when the Public list opens.
const queryClient = new QueryClient({
	defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

createRoot(document.getElementById("root")!).render(
	<React.StrictMode>
		<QueryClientProvider client={queryClient}>
			<AlertProvider>
				<AuthProvider>
					<BrowserRouter useTransitions={false}>
						<AppContainer />
					</BrowserRouter>
				</AuthProvider>
			</AlertProvider>
		</QueryClientProvider>
	</React.StrictMode>
);

watchInstall();
startDialogHistory();

// Only a build has one (ADR 0026)
if (import.meta.env.PROD) startServiceWorker();
