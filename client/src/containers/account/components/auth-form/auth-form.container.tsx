import { useAlert, useCommit } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { useEffect, useRef } from "react";

import { useGoToTracker } from "../../use-go-to-tracker";

import Form from "./auth-form";
import type { AuthFormData, AuthFormProps } from "./auth-form";

// Each action clears the alert, runs once at a time, and shows its failure (the server's message when it sent one) as an
// alert. After a success the form closes, so the account page shows the signed-in (or signed-out) view.
// A log in or sign up form closes as soon as there is a user (account.page.tsx), but a sign-in ends only when its first
// sync has. The user can have gone on by then, so an alert that is newer stays (#321).
interface AuthFormContainerProps extends Pick<AuthFormProps, "mode" | "goBack"> {
	/** The action has succeeded, maybe after the user has left the form. */
	onDone: () => void;
}

const AuthFormContainer = ({ onDone, ...props }: AuthFormContainerProps) => {
	const { signIn, signUp, changePassword, deleteAccount } = useAuth();
	const { clearAlert, showAlert } = useAlert();
	const { isPending, commit } = useCommit();
	const goToTracker = useGoToTracker();

	// Not when the user has gone elsewhere while the server was slow
	const isShown = useRef(false);
	useEffect(() => {
		isShown.current = true;
		return () => void (isShown.current = false);
	}, []);
	const onUser = () => {
		if (isShown.current) goToTracker();
	};

	const act = (action: (data: AuthFormData) => Promise<unknown>) => (data: AuthFormData) =>
		void commit(async () => {
			clearAlert();
			await action(data);
			onDone();
		});

	return (
		<Form
			{...props}
			isPending={isPending}
			login={act((data) => signIn(data, onUser))}
			register={act((data) => signUp(data, onUser))}
			password={act(async (data) => {
				await changePassword(data);
				showAlert("Your password is changed, and you're logged out on all other devices.");
			})}
			remove={act(({ password }) => deleteAccount(password))}
		/>
	);
};

export default AuthFormContainer;
