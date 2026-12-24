import { useAlert, useCommit } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { useEffect, useRef } from "react";

import Form from "./auth-form";
import type { AuthFormData, AuthFormProps } from "./auth-form";

// Each action clears the alert, runs once at a time, and shows its failure (the server's message when it sent one) as an
// alert. After a success the form closes, so the account page shows the signed-in (or signed-out) view.
// A sign-in ends only when its first sync has. The user can have gone on by then, so it leaves alone what they see: another
// form, and an alert that is newer (#321).
interface AuthFormContainerProps extends Pick<AuthFormProps, "mode" | "goBack"> {
	/** The action has succeeded. */
	onDone: () => void;
}

const AuthFormContainer = ({ onDone, ...props }: AuthFormContainerProps) => {
	const { signIn, signUp, deleteAccount } = useAuth();
	const { clearAlert } = useAlert();
	const { isPending, commit } = useCommit();
	const isOpen = useRef(false);
	useEffect(() => {
		isOpen.current = true;
		return () => void (isOpen.current = false);
	}, []);

	const act = (action: (data: AuthFormData) => Promise<unknown>) => (data: AuthFormData) =>
		void commit(async () => {
			clearAlert();
			await action(data);
			if (isOpen.current) onDone();
		});

	return (
		<Form
			{...props}
			isPending={isPending}
			login={act(signIn)}
			register={act(signUp)}
			update={() => {}}
			connect={() => {}}
			remove={act(({ password }) => deleteAccount(password))}
		/>
	);
};

export default AuthFormContainer;
