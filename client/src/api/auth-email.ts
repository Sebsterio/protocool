// The requests around the emails that the server sends (#468): the confirmation of an address, and a new password by link.
// Apart from auth.ts, because only pages that are loaded later use them.
import { SESSION_TIMEOUT_MS, authClient, meantFor, unwrap } from "./auth";
import { NO_ANSWER, isApiError } from "./call";

/** Waits for the answer. Without one, the error says so. */
async function answered(request: Promise<Parameters<typeof unwrap>[0]>): Promise<void> {
	try {
		unwrap(await request);
	} catch (error) {
		throw isApiError(error) ? error : new Error(NO_ANSWER, { cause: error });
	}
}
const inTime = () => ({ signal: AbortSignal.timeout(SESSION_TIMEOUT_MS) });

/** Asks for the email with the link that confirms the account's address. */
export const sendConfirmation = (email: string, userId: string) =>
	answered(authClient.sendVerificationEmail({ email, fetchOptions: meantFor(userId) }));

/** Confirms the address of the session's account with the token from the email. */
export const confirmEmail = (token: string, userId: string) =>
	answered(
		authClient.$fetch<unknown>("/confirm-email", {
			method: "POST",
			body: { token },
			...meantFor(userId),
		})
	);

/** The answer takes a few seconds, and is the same whether an email was sent or not. */
export const requestPasswordReset = (email: string) =>
	answered(authClient.requestPasswordReset({ email, fetchOptions: inTime() }));

// A new password whose answer got lost ends here too, when it is sent again
const DEAD_LINK =
	"This link doesn't work any more. If you have just set a password with it, log in with that one. A link works once, for 1 hour. To get a new one, use Forgot your password? in the log in form (log out first if you're logged in).";

/** Sets a new password with the token from the email. Every session of the account ends. */
export const resetPassword = (token: string, newPassword: string) =>
	answered(
		authClient
			.resetPassword({ token, newPassword, fetchOptions: inTime() })
			.then(({ data, error }) => {
				if (!error) return { data, error };
				const isDead = error.code === "INVALID_TOKEN";
				return { data: null, error: isDead ? { ...error, message: DEAD_LINK } : error };
			})
	);
