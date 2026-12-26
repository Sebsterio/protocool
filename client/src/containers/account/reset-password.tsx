import { resetPassword } from "@/api/auth-email";
import { useAlert, useCommit } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { useState } from "react";
import type { SubmitEvent } from "react";
import { useNavigate } from "react-router";

import { Button, Fieldset, Input, Page, PageTitle, Stack, Text } from "@/components";

import { useLinkToken } from "./link-token";

// The page of the link that sets a new password (A-38). The device keeps its data, as after an expired session.
const ResetPassword = () => {
	const { refresh } = useAuth();
	const { showAlert, clearAlert } = useAlert();
	const { isPending, commit } = useCommit();
	const navigate = useNavigate();
	const token = useLinkToken();
	const [password, setPassword] = useState("");
	const goToAccount = () => void navigate("/account", { replace: true });

	const handleSubmit = (e: SubmitEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (!token) return;
		void commit(async () => {
			clearAlert();
			await resetPassword(token, password);
			await refresh(); // this browser may have been logged in to the account
			showAlert("Your new password is set, and you're logged out on all devices. Log in with it.");
			goToAccount();
		});
	};

	return (
		<Page>
			<PageTitle text="Set a new password" />
			<Stack compact>
				{token ? (
					<form noValidate onSubmit={handleSubmit}>
						<Stack compact>
							<Fieldset disabled={isPending}>
								<Text>This logs you out on all devices. They keep their copy of your data.</Text>
								<Input
									type="password"
									name="new-password"
									autoComplete="new-password"
									label="New password"
									value={password}
									handler={setPassword}
								/>
								<Button primary text="Set password" />
							</Fieldset>
						</Stack>
					</form>
				) : (
					<Text>This link is incomplete. Please open the whole link from the email.</Text>
				)}
				<Button text="Go to your account" handler={goToAccount} />
			</Stack>
		</Page>
	);
};

export default ResetPassword;
