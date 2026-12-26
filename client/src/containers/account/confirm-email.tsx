import { confirmEmail } from "@/api/auth-email";
import { isApiError } from "@/api/call";
import { useAlert, useCommit } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { useNavigate } from "react-router";

import { Button, Page, PageTitle, Spinner, Stack, Text } from "@/components";

import AuthForm from "./components/auth-form";
import { useLinkToken } from "./link-token";

// The page of the link that confirms an email address (A-37). It needs a log in: the owner of a mistyped address gets the
// email too, and must not be able to confirm it.
const ConfirmEmail = () => {
	const { user, isLoading, forAccount, refresh } = useAuth();
	const { showAlert, clearAlert } = useAlert();
	const { isPending, commit } = useCommit();
	const navigate = useNavigate();
	const token = useLinkToken();
	const goToAccount = () => void navigate("/account", { replace: true });

	const confirm = (sent: string) => () =>
		void commit(async () => {
			clearAlert();
			try {
				await forAccount((id) => confirmEmail(sent, id));
			} catch (error) {
				if (isApiError(error) && error.status === 401) await refresh();
				throw error;
			}
			await refresh();
			showAlert("Your email address is confirmed.");
			goToAccount();
		});

	if (isLoading) return <Spinner />;
	return (
		<Page>
			<PageTitle text="Confirm your email address" />
			{!token ? (
				<Stack compact>
					<Text>This link is incomplete. Please open the whole link from the email.</Text>
					<Button text="Go to your account" handler={goToAccount} />
				</Stack>
			) : user ? (
				<Stack compact>
					<Text>You're logged in as {user.name}.</Text>
					<Button primary text="Confirm email address" busy={isPending} handler={confirm(token)} />
				</Stack>
			) : (
				<Stack compact>
					<Text>Log in to the account that you want to confirm the address of.</Text>
					<AuthForm mode="login" goBack={goToAccount} onDone={() => undefined} />
				</Stack>
			)}
		</Page>
	);
};

export default ConfirmEmail;
