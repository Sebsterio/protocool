import { useAlert, useCommit } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";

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
			login={act(signIn)}
			register={act(signUp)}
			password={act(async (data) => {
				await changePassword(data);
				showAlert("Your password is changed, and you're logged out on all other devices.");
			})}
			remove={act(({ password }) => deleteAccount(password))}
		/>
	);
};

export default AuthFormContainer;
