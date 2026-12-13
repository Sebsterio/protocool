import { errorMessage, useAlert, useReport } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { setMode, useMode } from "@/data/meta";

import AccountPage from "./account.page";

const AccountPageContainer = () => {
	const { user, signOut } = useAuth();
	const mode = useMode();
	const { showAlert, clearAlert } = useAlert();
	const report = useReport();

	// "Continue as guest": the same database, no sync (ADR 0022)
	const continueAsGuest = () => {
		clearAlert();
		report(() => setMode("guest"));
	};

	// Syncs, asks before dropping unsent changes, ends the session, clears the device. A failure stays signed in.
	const logout = async () => {
		clearAlert();
		try {
			await signOut();
		} catch (error) {
			showAlert(errorMessage(error));
		}
	};

	return (
		<AccountPage
			user={user}
			isGuest={mode === "guest"}
			logout={logout}
			skipAuth={continueAsGuest}
			clearError={clearAlert}
		/>
	);
};

export default AccountPageContainer;
