import { useAlert, useCommit } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";

import Form from "./auth-form";
import type { AuthFormData, AuthFormProps } from "./auth-form";

// Each action clears the alert, runs once at a time, and shows its failure (the server's message when it sent one) as an
// alert. After a success the form closes, so the account page shows the signed-in (or signed-out) view.
const AuthFormContainer = (props: Pick<AuthFormProps, "mode" | "goBack">) => {
	const { signIn, signUp, deleteAccount } = useAuth();
	const { clearAlert } = useAlert();
	const { isPending, commit } = useCommit();

	const act = (action: (data: AuthFormData) => Promise<unknown>) => (data: AuthFormData) =>
		void commit(async () => {
			clearAlert();
			await action(data);
			props.goBack();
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
