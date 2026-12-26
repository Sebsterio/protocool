// The requests around the emails that the server sends (#468): the confirmation of an address, and a new password by link.
// Apart from auth.ts, because only pages that are loaded later use them.
import { authClient, meantFor, unwrap } from "./auth";

/** Asks for the email with the link that confirms the account's address. */
export async function sendConfirmation(email: string, userId: string): Promise<void> {
	unwrap(await authClient.sendVerificationEmail({ email, fetchOptions: meantFor(userId) }));
}

/** Confirms the address of the session's account with the token from the email. */
export async function confirmEmail(token: string, userId: string): Promise<void> {
	unwrap(
		await authClient.$fetch<unknown>("/confirm-email", {
			method: "POST",
			body: { token },
			...meantFor(userId),
		})
	);
}

/** The answer takes a few seconds, and is the same whether an email was sent or not. */
export async function requestPasswordReset(email: string): Promise<void> {
	unwrap(await authClient.requestPasswordReset({ email }));
}

const DEAD_LINK =
	"This link doesn't work any more. It works once, for 1 hour. Ask for a new one under Forgot your password? on the Account page.";

/** Sets a new password with the token from the email. Every session of the account ends. */
export async function resetPassword(token: string, newPassword: string): Promise<void> {
	const { data, error } = await authClient.resetPassword({ token, newPassword });
	unwrap(
		error
			? {
					data: null,
					error: error.code === "INVALID_TOKEN" ? { ...error, message: DEAD_LINK } : error,
				}
			: { data, error: null }
	);
}
