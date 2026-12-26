import { AlertProvider } from "@/contexts/alert";
import { AuthProvider } from "@/contexts/auth";
import { readAppearance, startAppearance } from "@/data/appearance";
import { releaseWhenHidden } from "@/data/release";
import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

import AppContainer from "@/containers/app";
import { loadIconSet } from "@/containers/icon-set";
import { startDialogHistory } from "@/containers/modal/components";
import { watchInstall } from "@/utils/install";
import { startServiceWorker } from "@/utils/service-worker";

import "@/style/global/index.scss";
import "@/style/tokens.css";

startAppearance();
void loadIconSet(readAppearance(), false);

createRoot(document.getElementById("root")!).render(
	<React.StrictMode>
		<AlertProvider>
			<AuthProvider>
				<BrowserRouter useTransitions={false}>
					<AppContainer />
				</BrowserRouter>
			</AuthProvider>
		</AlertProvider>
	</React.StrictMode>
);

watchInstall();
releaseWhenHidden();
startDialogHistory();

// Only a build has one (ADR 0026)
if (import.meta.env.PROD) startServiceWorker();
