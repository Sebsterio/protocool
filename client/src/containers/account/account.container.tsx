import { sendConfirmation } from "@/api/auth-email";
import { isApiError } from "@/api/call";
import { useAlert, useCommit, useReport } from "@/contexts/alert";
import { NONE_UNSENT, SIGNED_OUT, useAuth } from "@/contexts/auth";
import { readDevice } from "@/data/device";
import type { Device } from "@/data/device";
import { useMode, useOwner, usePendingCount } from "@/data/meta";
import { useState, useSyncExternalStore } from "react";

import { AskDialog } from "@/containers/modal/components";
import { install, installStore } from "@/utils/install";

import AccountPage from "./account.page";
import { useArrival, useGoToTracker } from "./go-to-tracker";

const AccountPageContainer = () => {
	const {
		user,
		signOut,
		signOutElsewhere,
		continueAsGuest,
		leaveGuest,
		clearDevice,
		forAccount,
		refresh,
	} = useAuth();
	const mode = useMode();
	const owner = useOwner();
	const { showAlert, clearAlert } = useAlert();
	const report = useReport();
	const canInstall = useSyncExternalStore(installStore.subscribe, installStore.getSnapshot);

	useGoToTracker();
	const startArrival = useArrival();
	const skipAuth = () => {
		clearAlert();
		const arrive = startArrival();
		report(async () => {
			await continueAsGuest();
			arrive();
		});
	};

	const isGuest = mode === "guest";
	// An account's data stays when its session ends, or when clearing the device failed (#223)
	const canClearDevice = !user && !isGuest && !!owner;

	// What the user is asked to delete, as it was when the confirmation opened. A guest's device has an owner when it holds
	// an account's data too (its session expired)
	const [asking, setAsking] = useState<{ action: "leave" | "clear"; device: Device } | null>(null);
	const { isPending, commit } = useCommit();
	// Live: another tab may write while the confirmation is open
	const unsent = usePendingCount() ?? 0;
	// The confirmation no longer applies once the device is used in another way: it closes for good
	const isAsking = asking !== null && (asking.action === "leave" ? isGuest : canClearDevice);
	if (asking && !isAsking) setAsking(null);

	// Both delete everything but the device settings, so they ask first
	const ask = (action: "leave" | "clear") => () => {
		clearAlert();
		report(async () => setAsking({ action, device: await readDevice() }));
	};

	const confirm = ({ action, device }: { action: "leave" | "clear"; device: Device }) =>
		void commit(async () => {
			await (action === "leave" ? leaveGuest(device) : clearDevice(device));
			setAsking(null);
		});

	// Syncs, asks before dropping unsent changes, ends the session, clears the device. A failure stays signed in.
	const logout = () =>
		void commit(async () => {
			clearAlert();
			await signOut();
		});
	const logoutElsewhere = () =>
		void commit(async () => {
			clearAlert();
			await signOutElsewhere();
			showAlert(
				"You're logged out on all other devices. They keep their copy of your data.",
				"confirmation"
			);
		});
	const confirmEmail = () => {
		const email = user?.unconfirmedEmail;
		if (!email) return;
		void commit(async () => {
			clearAlert();
			try {
				await forAccount((id) => sendConfirmation(email, id));
			} catch (error) {
				// The address was confirmed in another browser, or the session has ended: the page then shows that
				if (isApiError(error) && [400, 401].includes(error.status)) await refresh();
				throw isApiError(error) && error.status === 401
					? new Error(SIGNED_OUT, { cause: error })
					: error;
			}
			showAlert(
				`An email with a link is on its way to ${email}. The link works for 24 hours.`,
				"confirmation"
			);
		});
	};

	return (
		<>
			<AccountPage
				user={user}
				isGuest={isGuest}
				hasOwner={!!owner}
				canClearDevice={canClearDevice}
				canInstall={canInstall}
				isPending={isPending}
				logout={logout}
				logoutElsewhere={logoutElsewhere}
				sendConfirmation={confirmEmail}
				skipAuth={skipAuth}
				leaveGuest={ask("leave")}
				clearDevice={ask("clear")}
				install={install}
				clearError={clearAlert}
			/>
			{isAsking && (
				<AskDialog
					title={asking.action === "leave" ? "Leave guest mode?" : "Clear this device?"}
					onCancel={() => setAsking(null)}
					isPending={isPending}
					choices={[
						{
							label: asking.action === "leave" ? "Delete data and leave" : "Delete data",
							onChoose: () => confirm(asking),
						},
					]}
				>
					<p>
						All entries and protocols on this device will be deleted. This can't be undone. Your
						theme, mode and tracker settings stay.
					</p>
					{asking.device.owner ? (
						<p>
							This includes an account's data.{" "}
							{unsent > 0 ? `Unsent changes: ${unsent}. They can't be recovered.` : NONE_UNSENT} To
							keep it on this device, cancel and log in to that account first. If that account
							doesn't exist any more, this may be the last copy of its data: cancel, and{" "}
							{asking.action === "clear" ? "continue as guest" : "stay in guest mode"} to use it.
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
