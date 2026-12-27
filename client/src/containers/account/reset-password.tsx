import { resetPassword } from "@/api/auth-email";
import { useAlert, useCommit } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { useState } from "react";
import type { SubmitEvent } from "react";

import { Button, Fieldset, Input, Page, PageTitle, Stack, Text } from "@/components";

import { useGoToAccount, useLinkToken } from "./link-token";

// The page of the link that sets a new password (A-38). The device keeps its data, as after an expired session.
const ResetPassword = () => {
	const { refresh, userId } = useAuth();
	const { showAlert, clearAlert } = useAlert();
	const { isPending, commit } = useCommit();
	const token = useLinkToken();
	const [password, setPassword] = useState("");
	const goToAccount = useGoToAccount();

	const handleSubmit = (e: SubmitEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (!token) return;
		void commit(async () => {
			clearAlert();
			await resetPassword(token, password);
			await refresh(); // this browser may have been logged in to the account
			// The link can be another account's than the one that is logged in here
			showAlert(
				userId()
					? "The new password is set. The account that the link was for is logged out on all devices."
					: "Your new password is set, and you're logged out on all devices. Log in with it.",
				"confirmation"
			);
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
								<Text>
									This is for the account that the link was sent for. It logs that account out on
									all devices. They keep their copy of its data.
								</Text>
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
