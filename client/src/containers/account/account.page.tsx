import type { SessionUser } from "@/api/auth";
import { useState } from "react";

import { Button, Heading, Page, Stack } from "@/components";

import AuthForm from "./components/auth-form";
import type { AuthFormMode } from "./components/auth-form/auth-form";

interface AccountPageProps {
	user: SessionUser | null;
	isGuest: boolean;
	/** Signed out, with an account's data still on the device. */
	canClearDevice: boolean;
	logout: () => void;
	skipAuth: () => void;
	leaveGuest: () => void;
	clearDevice: () => void;
	clearError: () => void;
}

const AccountPage = ({
	user,
	isGuest,
	canClearDevice,
	logout,
	skipAuth,
	leaveGuest,
	clearDevice,
	clearError,
}: AccountPageProps) => {
	const [opened, setOpened] = useState<{ mode: AuthFormMode; userId: string | undefined } | null>(
		null
	);
	// A signed-in user's form is for their account only. When the tab becomes another user's, it closes: a second click on
	// a refused Delete account would delete that user's account (#222). For good: it doesn't open again when they return
	const isStale = !!opened?.userId && opened.userId !== user?.id;
	if (isStale) setOpened(null);
	const form = opened && !isStale ? opened.mode : null;

	const openForm = (mode: AuthFormMode) => {
		clearError();
		setOpened({ mode, userId: user?.id });
	};

	const closeForm = () => {
		clearError();
		setOpened(null);
	};

	return (
		<Page>
			{form ? (
				<AuthForm mode={form} goBack={closeForm} />
			) : user ? (
				<Stack compact>
					<Heading text={`Welcome, ${user.name}`} />
					<Button text="Log out" handler={logout} />
					<Button text="Connect with PT" handler={() => openForm("connect")} />
					<Button text="Manage account" handler={() => openForm("update")} />
					<Button text="Delete account" handler={() => openForm("remove")} />
				</Stack>
			) : (
				<Stack compact>
					<Button text="Log in" handler={() => openForm("login")} />
					<Button text="Create account" handler={() => openForm("register")} />
					{isGuest ? (
						<Button text="Leave guest mode" handler={leaveGuest} />
					) : (
						<Button primary text="Continue as guest" handler={skipAuth} />
					)}
					{canClearDevice && <Button text="Clear this device" handler={clearDevice} />}
				</Stack>
			)}
		</Page>
	);
};

export default AccountPage;
