import { AlertProvider } from "@/contexts/alert";
import { AuthProvider } from "@/contexts/auth";
import { ModalProvider } from "@/contexts/modal";
import { startAppearance } from "@/data/appearance";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

import AppContainer from "@/containers/app";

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
					<ModalProvider>
						<BrowserRouter useTransitions={false}>
							<AppContainer />
						</BrowserRouter>
					</ModalProvider>
				</AuthProvider>
			</AlertProvider>
		</QueryClientProvider>
	</React.StrictMode>
);
