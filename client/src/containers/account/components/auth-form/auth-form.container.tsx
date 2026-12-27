import { requestPasswordReset } from "@/api/auth-email";
import { useAlert, useCommit } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { useRef } from "react";

import { announce } from "@/utils/announce";

import { useArrival } from "../../go-to-tracker";

import Form, { TAKES_SECONDS } from "./auth-form";
import type { AuthFormData, AuthFormProps } from "./auth-form";

// Each action clears the alert, runs once at a time, and shows its failure (the server's message when it sent one) as an
// alert. After a success the form closes, so the account page shows the signed-in (or signed-out) view.
// A log in or sign up form closes as soon as there is a user (account.page.tsx), but a sign-in ends only when its first
// sync has. The user can have gone on by then, so an alert that is newer stays (#321).
interface AuthFormContainerProps extends Pick<AuthFormProps, "mode" | "goBack" | "forget"> {
	/** The action has succeeded, maybe after the user has left the form. */
	onDone: () => void;
}

const AuthFormContainer = ({ onDone, ...props }: AuthFormContainerProps) => {
	const { signIn, signUp, changePassword, deleteAccount } = useAuth();
	const { clearAlert, showAlert } = useAlert();
	const { isPending, commit } = useCommit();
	const startArrival = useArrival();
	// The user has closed the form while the server was slow, so they stay on the page
	const isClosed = useRef(false);
	const goBack = () => {
		isClosed.current = true;
		props.goBack();
	};

	const act = (action: (data: AuthFormData) => Promise<unknown>) => (data: AuthFormData) =>
		void commit(async () => {
			clearAlert();
			await action(data);
			onDone();
		});

	const join = (enter: (data: AuthFormData, onUser: () => void) => Promise<void>) =>
		act((data) => {
			const arrive = startArrival();
			return enter(data, () => {
				if (!isClosed.current) arrive();
			});
		});

	return (
		<Form
			{...props}
			goBack={goBack}
			isPending={isPending}
			login={join(signIn)}
			register={join(signUp)}
			password={act(async (data) => {
				await changePassword(data);
				showAlert(
					"Your password is changed, and you're logged out on all other devices.",
					"confirmation"
				);
			})}
			forgot={act(async ({ email }) => {
				announce(TAKES_SECONDS);
				try {
					await requestPasswordReset(email);
				} catch (error) {
					if (!isClosed.current) throw error;
				}
				if (isClosed.current) return; // what they do by now has alerts of its own
				showAlert(
					"If this address belongs to an account and is confirmed, an email with a link is on its way. The link works for 1 hour.",
					"confirmation"
				);
			})}
			remove={act(({ password }) => deleteAccount(password))}
		/>
	);
};

export default AuthFormContainer;
