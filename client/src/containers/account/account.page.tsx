import type { SessionUser } from "@/api/auth";
import { useState } from "react";
import { Link } from "react-router";

import { Button, Heading, Page, PageTitle, Stack, Text } from "@/components";
import { PRIVACY_PATH } from "@/routes/paths";

import AuthForm from "./components/auth-form";
import type { AuthFormMode } from "./components/auth-form/auth-form";

import "./account.scss";

interface AccountPageProps {
	user: SessionUser | null;
	isGuest: boolean;
	/** An account's data is on the device, from before its session ended. */
	hasOwner: boolean;
	/** Signed out, with an account's data still on the device. */
	canClearDevice: boolean;
	/** The browser offers to install the app. */
	canInstall: boolean;
	/** A log out is under way. */
	isPending: boolean;
	logout: () => void;
	logoutElsewhere: () => void;
	sendConfirmation: () => void;
	skipAuth: () => void;
	leaveGuest: () => void;
	clearDevice: () => void;
	install: () => void;
	clearError: () => void;
}

const FORM_TITLES: Record<AuthFormMode, string> = {
	login: "Log in",
	register: "Create account",
	password: "Change password",
	remove: "Delete account",
	forgot: "Forgot your password?",
};

// Where a guest's data is, and how to keep it (A-18). A new account would replace an account's data that is on the device
const GuestNotice = ({ hasOwner }: { hasOwner: boolean }) => (
	<Text>
		{hasOwner
			? "This device also holds an account's data. What you change as a guest is only on this device."
			: "Your data is only on this device."}{" "}
		Some browsers delete a site's data when you haven't used it for a while.{" "}
		{hasOwner
			? "To keep a copy on the server, log in to that account."
			: "With an account, there is a copy on the server."}
	</Text>
);

const AccountPage = ({
	user,
	isGuest,
	hasOwner,
	canClearDevice,
	canInstall,
	isPending,
	logout,
	logoutElsewhere,
	sendConfirmation,
	skipAuth,
	leaveGuest,
	clearDevice,
	install,
	clearError,
}: AccountPageProps) => {
	const [opened, setOpened] = useState<{ mode: AuthFormMode; userId: string | undefined } | null>(
		null
	);
	// A form is for whoever was here when it opened. When the tab becomes another user's, it closes: a second click on a
	// refused Delete account would delete that user's account (#222), and a signed-in user has no use for a log in form
	// (#374). For good: it doesn't open again when they return
	const isStale = !!opened && opened.userId !== user?.id;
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

	// The form's action has succeeded. A sign-in can have ended without a user (#348), or after the user has opened a form
	// of their account, and that one stays (#321)
	const closeDoneForm = (done: AuthFormMode) =>
		setOpened((now) => (now?.userId && now.mode !== done ? now : null));

	const installButton = canInstall && <Button text="Install" handler={install} />;

	return (
		<Page>
			<PageTitle text={form ? FORM_TITLES[form] : "Account"} />
			{form ? (
				<AuthForm
					mode={form}
					goBack={closeForm}
					forget={() => openForm("forgot")}
					onDone={() =>
						// This one takes seconds, and the user can have opened another form meanwhile
						form === "forgot"
							? setOpened((now) => (now === opened ? null : now))
							: closeDoneForm(form)
					}
				/>
			) : user ? (
				<Stack compact>
					<Heading text={`Welcome, ${user.name}`} />
					{user.unconfirmedEmail && (
						<>
							<Text>
								Your email address, {user.unconfirmedEmail}, isn't confirmed. If you forget your
								password, only a confirmed address can get a link to set a new one.
							</Text>
							<Button text="Send confirmation email" busy={isPending} handler={sendConfirmation} />
						</>
					)}
					<Button text="Log out" busy={isPending} handler={logout} />
					<Button text="Log out other devices" busy={isPending} handler={logoutElsewhere} />
					<Button text="Change password" handler={() => openForm("password")} />
					<Button text="Delete account" handler={() => openForm("remove")} />
					{installButton}
				</Stack>
			) : (
				<Stack compact>
					{isGuest && <GuestNotice hasOwner={hasOwner} />}
					<Button text="Log in" handler={() => openForm("login")} />
					<Button text="Create account" handler={() => openForm("register")} />
					{isGuest ? (
						<>
							{installButton}
							<Button text="Leave guest mode" handler={leaveGuest} />
						</>
					) : (
						<Button primary text="Continue as guest" handler={skipAuth} />
					)}
					{canClearDevice && <Button text="Clear this device" handler={clearDevice} />}
				</Stack>
			)}
			{/* Also under the form of a new account, before it is sent (A-39) */}
			<p className="account-privacy">
				<Link to={PRIVACY_PATH}>Privacy policy</Link>
			</p>
		</Page>
	);
};

export default AccountPage;
