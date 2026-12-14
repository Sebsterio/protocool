import type { SessionUser } from "@/api/auth";
import { useState } from "react";

import { Button, Heading, Page, Stack } from "@/components";

import AuthForm from "./components/auth-form";
import type { AuthFormMode } from "./components/auth-form/auth-form";

interface AccountPageProps {
	user: SessionUser | null;
	isGuest: boolean;
	logout: () => void;
	skipAuth: () => void;
	leaveGuest: () => void;
	clearError: () => void;
}

const AccountPage = ({
	user,
	isGuest,
	logout,
	skipAuth,
	leaveGuest,
	clearError,
}: AccountPageProps) => {
	const [form, setForm] = useState<AuthFormMode | null>(null);

	const openForm = (mode: AuthFormMode) => {
		clearError();
		setForm(mode);
	};

	const closeForm = () => {
		clearError();
		setForm(null);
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
				</Stack>
			)}
		</Page>
	);
};

export default AccountPage;
