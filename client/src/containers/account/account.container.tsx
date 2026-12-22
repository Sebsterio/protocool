import { errorMessage, useAlert, useCommit, useReport } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { readDevice } from "@/data/device";
import type { Device } from "@/data/device";
import { setMode, useMode, usePendingCount } from "@/data/meta";
import { leaveGuestMode } from "@/sync/sync-service";
import { useState } from "react";

import { AskDialog } from "@/containers/modal/components";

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

	// The data the user is asked to give up, as it was when the confirmation opened. It has an owner when the device holds
	// an account's data too (its session expired)
	const [leaving, setLeaving] = useState<Device | null>(null);
	const { isPending, commit } = useCommit();
	// Live: another tab may write while the confirmation is open
	const unsent = usePendingCount() ?? 0;
	// The confirmation no longer applies once the device has left guest mode in another tab
	const isAsking = leaving !== null && mode === "guest";

	// Leaving guest mode deletes everything but the device settings (A-9), so it asks first
	const askToLeave = () => {
		clearAlert();
		report(async () => setLeaving(await readDevice()));
	};

	const leave = (device: Device) =>
		void commit(async () => {
			await leaveGuestMode(device);
			setLeaving(null);
		});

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
		<>
			<AccountPage
				user={user}
				isGuest={mode === "guest"}
				logout={logout}
				skipAuth={continueAsGuest}
				leaveGuest={askToLeave}
				clearError={clearAlert}
			/>
			{isAsking && (
				<AskDialog
					title="Leave guest mode?"
					onCancel={() => setLeaving(null)}
					isPending={isPending}
					choices={[{ label: "Delete data and leave", onChoose: () => leave(leaving) }]}
				>
					<p>
						All entries and protocols on this device will be deleted. This can't be undone. Your
						theme, mode and cell size stay.
					</p>
					{leaving.owner ? (
						<p>
							This includes an account's data.{" "}
							{unsent > 0
								? `Unsent changes: ${unsent}. They can't be recovered.`
								: "All its changes have been sent."}{" "}
							To keep it on this device, cancel and log in to that account first.
						</p>
					) : (
						<p>To keep them, cancel and create an account or log in first.</p>
					)}
				</AskDialog>
			)}
		</>
	);
};

export default AccountPageContainer;
