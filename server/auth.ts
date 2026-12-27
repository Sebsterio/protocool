// Better Auth (ADR 0024): email and password, cookie sessions stored in MongoDB, rate limits stored in MongoDB, and
// account deletion, which owner.ts does in one transaction. Everything specific to Better Auth lives in this module, so
// swapping the library later stays local (owner.ts names its collections).
//
// Better Auth answers everything under /api/auth/* itself (its endpoints are outside the shared contract). Our own
// endpoints read the session through sessionUser().
import { ACCOUNT_HEADER, cleanString, isReadableName } from "@app/shared";
import { betterAuth } from "better-auth";
import type { AuthContext } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import {
	APIError,
	createAuthEndpoint,
	createAuthMiddleware,
	isAPIError,
	sessionMiddleware,
} from "better-auth/api";
import { verifyJWT } from "better-auth/crypto";
import { fromNodeHeaders } from "better-auth/node";
import type { Request } from "express";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import type { Logger } from "pino";
import { z } from "zod";

import { isCommonPassword } from "./common-passwords.ts";
import {
	type Email,
	type EmailKind,
	EmailRefused,
	type SendEmail,
	confirmationEmail,
	countEmail,
	emailUnavailable,
	resetEmail,
	uncountEmail,
} from "./email.ts";
import {
	ACCOUNT_WAITS,
	CONFIRMATION_SECONDS,
	EMAIL_WAITS,
	FAILED_EMAIL_WAIT_MS,
	NETWORK_WAITS,
	RESET_NETWORK_WAITS,
	RESET_SECONDS,
	SIGN_UP_WAITS,
} from "./limits.ts";
import { HttpError } from "./middleware/errors.ts";
import NetworkAttempt from "./models/network-attempt.ts";
import SignInFailure from "./models/sign-in-failure.ts";
import { deleteAccount, forgetResetLinks, touchOwner } from "./owner.ts";
import { networkOf } from "./rate-limit.ts";
import { forgetFirstPages } from "./routes/library.ts";
import {
	KNOWN_BROWSER_COOKIE,
	KNOWN_BROWSER_SECONDS,
	MAX_EMAIL_LENGTH,
	SIGN_UP_BROWSER_COOKIE,
	SIGN_UP_BROWSER_SECONDS,
	attemptKeys,
	countAttempt,
	forgetAttempts,
	forgetNetworkAttempts,
	inWords,
	isAcceptable,
	isAddress,
	isAttempt,
	isCheckable,
	knownBrowser,
	uncountAttempt,
	waitFor,
} from "./sign-in-limit.ts";

/**
 * The request header Better Auth reads the client IP from (rate limits, session tracking). app.ts writes it from
 * Express's req.ip (TRUST_PROXY_HOPS) on every request, overwriting whatever the client sent, so a client can't pick
 * its own IP by sending this header or X-Forwarded-For.
 */
export const CLIENT_IP_HEADER = "x-protocool-client-ip";

/**
 * The Better Auth endpoints the app uses. app.ts forwards only these to Better Auth: every request it sees writes a
 * rate-limit row keyed by IP and path, so unknown paths (and endpoints we don't use) go to the JSON 404 instead.
 */
export const AUTH_PATHS = [
	"/sign-up/email",
	"/sign-in/email",
	"/sign-out",
	"/get-session",
	"/delete-user",
	"/change-password",
	"/revoke-other-sessions",
	"/send-verification-email",
	"/confirm-email",
	"/request-password-reset",
	"/reset-password",
] as const;

/** Those that send an email. */
export const EMAIL_PATHS = ["/send-verification-email", "/request-password-reset"];

/** The one method the app uses on each of them. Any other method is answered with the JSON 404 before Better Auth sees it. */
export const AUTH_METHODS: Record<(typeof AUTH_PATHS)[number], string> = {
	"/sign-up/email": "POST",
	"/sign-in/email": "POST",
	"/sign-out": "POST",
	"/get-session": "GET",
	"/delete-user": "POST",
	"/change-password": "POST",
	"/revoke-other-sessions": "POST",
	"/send-verification-email": "POST",
	"/confirm-email": "POST",
	"/request-password-reset": "POST",
	"/reset-password": "POST",
};

/**
 * A display name: shown to everyone as a published protocol's author, and copied into the sources of protocols that
 * import it. Better Auth stores the name as sent, so the bounds apply to the raw string: 1 to 100 characters, readable
 * for others, and the shared string rule (ADR 0032): well formed, no control characters.
 */
const NAME_ERROR = "Name must be 1 to 100 visible characters, and none that turn the text around";
const DisplayName = cleanString().max(100).refine(isReadableName);

const EASY_PASSWORD = "That password is too easy to guess. Please choose another one.";

/** The machine that the server runs on: development, never a visitor behind Cloud Run's proxy. */
const LOOPBACK = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];

/** What our own rules refuse in a sign-up, beyond Better Auth's. */
function signUpProblem({ email, password, image }: Record<string, unknown>): string | undefined {
	if (image !== undefined) return "An account has no image";
	if (typeof email !== "string" || typeof password !== "string") return undefined; // Better Auth refuses these
	if (email.length > MAX_EMAIL_LENGTH)
		return `The email address can be up to ${MAX_EMAIL_LENGTH} characters`;
	if (isCommonPassword(password, email)) return EASY_PASSWORD;
	return undefined;
}

/**
 * What Better Auth logs as an error when it rightly refuses a request (403). Anyone can send one, and errors email the
 * owner (scripts/setup-gcp.sh), so these are warnings here.
 */
const REFUSAL =
	/^(Invalid (origin|callbackURL|redirectURL|errorCallbackURL|newUserCallbackURL): |Blocked cross-site navigation)/;

/** MongoDB's codes for losing to another write: a duplicate key, and a conflict with a transaction under way. */
const LOST_WRITE = [11000, 112];

/**
 * Whether Better Auth reports a sign-up that lost to another one with the same email at the same moment (#329). The user
 * gets a 422, as for any email that is taken. Better Auth has the same message for a failing database, so its error decides.
 */
const isDuplicateSignUp = (message: string, error: unknown) =>
	message === "Failed to create user" &&
	error instanceof mongoose.mongo.MongoServerError &&
	LOST_WRITE.includes(Number(error.code));

/** Longer than any request takes: a password older than this wasn't changed during a sign-in. */
const RECENT_MS = 10 * 60_000;

export interface AuthOptions {
	/** The app's own origin: Better Auth's base URL and its only trusted origin. */
	appOrigin: string;
	/** BETTER_AUTH_SECRET: signs the session cookie. */
	secret: string;
	/** The app's pino logger: Better Auth's own messages go there instead of stderr. */
	logger: Logger;
	/** Without it, no email is sent, and app.ts refuses what needs one. */
	sendEmail?: SendEmail;
	/** How long the answer to a request for a new password takes. */
	resetAnswerMs: number;
}

/**
 * Confirms an address with the token from the email. Better Auth's own endpoint is a GET with the token in the query, which
 * the hosting logs. This takes the same token in the body, and works again until the token expires. It needs a session of
 * the account: the owner of a mistyped address gets the email too, and must not be able to confirm it, because a confirmed
 * address can set a new password.
 */
const confirmEmail = createAuthEndpoint(
	"/confirm-email",
	{
		method: "POST",
		body: z.object({ token: z.string().max(2000) }),
		use: [sessionMiddleware],
	},
	async (ctx) => {
		const payload = await verifyJWT(ctx.body.token, ctx.context.secret);
		const { success, data } = Confirmation.safeParse(payload);
		const { user: holder } = ctx.context.session;
		if (success && data.userId !== holder.id)
			throw new APIError("FORBIDDEN", {
				code: "OTHER_ACCOUNT",
				message: "This link belongs to another account. Please log in to that one first.",
			});
		const user = success ? await ctx.context.internalAdapter.findUserById(data.userId) : null;
		if (!success || !user || user.email.toLowerCase() !== data.email)
			throw new APIError("BAD_REQUEST", {
				code: "INVALID_TOKEN",
				message: "This link doesn't work any more. Please ask for a new one on the Account page.",
			});
		if (!user.emailVerified)
			await ctx.context.internalAdapter.updateUser(user.id, { emailVerified: true });
		return ctx.json({ status: true });
	}
);
/** What Better Auth signs for the confirmation of an address. Strict, so that no other token of its passes for one. */
const Confirmation = z.strictObject({
	email: z.string(),
	userId: z.string().regex(/^[0-9a-f]{24}$/),
	iat: z.number(),
	exp: z.number(),
});

const JUST_SENT = "We have just sent an email to this address, if we could.";

/** The Better Auth endpoints that act on the session's account, so the request must name it (ACCOUNT_HEADER). */
const ACCOUNT_BOUND_PATHS = [
	"/sign-out",
	"/delete-user",
	"/change-password",
	"/revoke-other-sessions",
	"/send-verification-email",
	"/confirm-email",
];

/**
 * Compares the account a request is meant for (ACCOUNT_HEADER) with the session's user (#222). Returns the refusal, or
 * undefined when they match. A missing header is refused too, so a caller that forgets it can't skip the check.
 */
export function accountProblem(expected: string | undefined | null, userId: string) {
	if (!expected)
		return {
			status: 400,
			code: "bad_request",
			message: `The ${ACCOUNT_HEADER} header is required`,
		} as const;
	if (expected !== userId)
		return {
			status: 409,
			code: "conflict",
			message: "This browser is signed in to another account now",
		} as const;
	return undefined;
}

function buildAuth({ appOrigin, secret, logger, sendEmail, resetAnswerMs }: AuthOptions) {
	const db = mongoose.connection.db;
	if (!db) throw new HttpError(503, "unavailable", "Database unavailable");

	const keys = attemptKeys(secret);
	// They go by themselves after a day
	const logForgetting = (err: unknown) =>
		logger.error({ err, component: "better-auth" }, "Forgetting the attempts failed");
	const ipOf = (headers: Headers | undefined) => headers?.get(CLIENT_IP_HEADER) ?? "";
	const refuseFor = (what: string, wait: number) => {
		throw new APIError("TOO_MANY_REQUESTS", {
			message: `${what} Please try again in ${inWords(wait)}.`,
		});
	};
	const knownBrowserCookie = {
		httpOnly: true,
		sameSite: "lax",
		secure: appOrigin.startsWith("https:"),
		path: "/api/auth",
	} as const;
	/** What the cookie of a browser that knows the account's present password holds. */
	const knownValue = async (
		{ internalAdapter }: Pick<AuthContext, "internalAdapter">,
		userId: string
	) => {
		const account = await internalAdapter.findCredentialAccount(userId);
		return knownBrowser(secret, userId, account?.password ?? "");
	};
	/** Whether the password of this sign-in, which was right a moment ago, has been replaced since (#423). */
	const isReplaced = async (
		{ internalAdapter, password }: Pick<AuthContext, "internalAdapter" | "password">,
		userId: string,
		given: unknown
	) => {
		const account = await internalAdapter.findCredentialAccount(userId);
		if (!account?.password || Date.now() - account.updatedAt.getTime() > RECENT_MS) return false;
		return !(await password.verify({ hash: account.password, password: String(given) }));
	};
	const endOtherSessions = ({ userId, token }: { userId: string; token: string }) =>
		mongoose.connection
			.collection("session")
			.deleteMany({ userId: new mongoose.Types.ObjectId(userId), token: { $ne: token } });

	/**
	 * Sends an email that counts against the day's number. Rejects when it wasn't sent, after logging why. An email that
	 * certainly wasn't is taken back from the count, and calls `takeBack`.
	 */
	const deliver = async (kind: EmailKind, email: Email, takeBack?: () => Promise<unknown>) => {
		try {
			if (!(await countEmail(kind))) {
				await takeBack?.();
				throw new Error(`No more emails today: ${kind}`);
			}
			await sendEmail?.(email).catch(async (err: unknown) => {
				if (err instanceof EmailRefused)
					await Promise.all([uncountEmail(kind), takeBack?.()]).catch(logForgetting);
				throw err;
			});
		} catch (err) {
			logger.error({ err, component: "email", kind }, "An email wasn't sent");
			throw emailUnavailable("The email couldn't be sent. Please try again later.");
		}
	};
	/** After a restore, the owner has to end these accounts' old passwords again (scripts/restore-test.sh). */
	const logReplacedPassword = (userId: string) => logger.info({ userId }, "Password replaced");
	/** When the requests for a new password that are under way came in. */
	const resetsSince = new WeakMap<globalThis.Request, number>();

	return betterAuth({
		appName: "Protocool",
		baseURL: appOrigin,
		basePath: "/api/auth",
		secret,
		trustedOrigins: [appOrigin],
		// The same driver and connection as Mongoose; the client enables Better Auth's transactions.
		database: mongodbAdapter(db, { client: mongoose.connection.getClient() }),
		emailAndPassword: {
			enabled: true,
			resetPasswordTokenExpiresIn: RESET_SECONDS,
			revokeSessionsOnPasswordReset: true,
			// The user can't know that it failed: that would tell that the address has an account
			sendResetPassword: async ({ user, token }) => {
				// Only a confirmed address (user, 2026-12-26): the owner of a mistyped one would get into the account
				const isThere = await touchOwner(new mongoose.Types.ObjectId(user.id));
				if (!user.emailVerified || !isThere) return forgetResetLinks(user.id);
				await deliver("reset", resetEmail(user.email, appOrigin, token)).catch(() => undefined);
			},
			onPasswordReset: async ({ user }, request) => {
				logReplacedPassword(user.id);
				// A sign-in with the old password can have stored its session while the transaction ran, and earlier emails
				// have links of their own
				await mongoose.connection
					.collection("session")
					.deleteMany({ userId: new mongoose.Types.ObjectId(user.id) });
				await forgetResetLinks(user.id);
				// Whoever forgot the password has often tried it too many times
				const { id, email } = user;
				const network = keys.network(email, networkOf(ipOf(request?.headers)));
				await Promise.all([
					forgetAttempts(keys.address(email), keys.knownBrowser(id), keys.withSession(id)),
					forgetNetworkAttempts(network),
				]).catch(logForgetting);
			},
		},
		emailVerification: {
			sendOnSignUp: !!sendEmail,
			expiresIn: CONFIRMATION_SECONDS,
			sendVerificationEmail: async ({ user, token }, request) => {
				const key = keys.emails("confirmation", user.email);
				// The hook below has counted a request for one, but not the email of a new account
				if (request && new URL(request.url).pathname.endsWith("/sign-up/email")) {
					const isAllowed = await countAttempt(NetworkAttempt, key, EMAIL_WAITS.confirmation).catch(
						(err: unknown) => {
							logger.error({ err, component: "email" }, "Counting a new account's email failed");
							return false;
						}
					);
					if (!isAllowed) return;
				}
				// The wait doesn't grow to a day for emails that weren't sent. For a new password it does grow: a shorter wait
				// would tell that the address has an account
				await deliver("confirmation", confirmationEmail(user.email, appOrigin, token), () =>
					uncountAttempt(key, FAILED_EMAIL_WAIT_MS)
				);
			},
		},
		// Only a hash of a link's token is stored, so neither the database nor a backup opens an account
		verification: { storeIdentifier: "hashed" },
		plugins: [{ id: "protocool", endpoints: { confirmEmail } }],
		// Session durations: Better Auth's defaults (7 days, renewed at most once a day), recorded in ADR 0024. Only
		// /get-session renews one (sessionUser).
		user: {
			deleteUser: {
				enabled: true,
				// Deletes everything, Better Auth's own documents included, in one transaction. What Better Auth deletes next
				// is already gone, except for a session that a concurrent sign-in created meanwhile.
				beforeDelete: async (user) => {
					await deleteAccount(user.id);
					// After a restore, the owner has to delete these accounts again (scripts/restore-test.sh)
					logger.info({ userId: user.id }, "Account deleted");
					forgetFirstPages();
					const { id, email } = user;
					const gone = [keys.address(email), keys.knownBrowser(id), keys.withSession(id)];
					await forgetAttempts(...gone).catch(logForgetting);
				},
			},
		},
		rateLimit: {
			// On in every environment (Better Auth's default is production only), so the tests see the real limits.
			enabled: true,
			// In MongoDB, so the limits hold across instances and restarts (ADR 0024).
			storage: "database",
			// Better Auth's defaults limit sign-in and sign-up to 3 per 10 s; deletion and a new password check one too, so
			// they get the same limit (the default for other paths is 100 per 10 s).
			customRules: {
				"/delete-user": { window: 10, max: 3 },
				"/change-password": { window: 10, max: 3 },
				"/send-verification-email": { window: 10, max: 3 },
				"/request-password-reset": { window: 10, max: 3 },
				"/reset-password": { window: 10, max: 3 },
				"/confirm-email": { window: 10, max: 5 },
			},
		},
		advanced: {
			ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
			// Explicit, so the origin check (trustedOrigins) runs in every environment: Better Auth skips it by default when
			// NODE_ENV is "test" or TEST is set, which Vitest does.
			disableOriginCheck: false,
			// Secure exactly when the app is served over https (not by NODE_ENV: e2e runs production on http).
			useSecureCookies: appOrigin.startsWith("https:"),
		},
		databaseHooks: {
			session: {
				create: {
					// The app uses neither, so they aren't kept (#223). The rate limits have their own record of the IP.
					before: () => Promise.resolve({ data: { ipAddress: "", userAgent: "" } }),
					// A sign-in that checked the password before the account was deleted can store its session during or after
					// the deletion. This waits for a deletion under way, and then removes the session (#223).
					after: async (session, ctx) => {
						const refuse = async (message: string) => {
							await mongoose.connection.collection("session").deleteOne({ token: session.token });
							throw new APIError("UNAUTHORIZED", { message });
						};
						const userId = new mongoose.Types.ObjectId(session.userId);
						// The session is stored already, and maybe a new account too. When the check itself fails, they stay
						const isGone = await touchOwner(userId).then(
							(exists) => !exists,
							(err: unknown) => {
								logger.error(
									{ err, component: "better-auth" },
									"Checking a new session's account failed"
								);
								return false;
							}
						);
						if (isGone) return refuse("This account no longer exists");
						if (ctx?.path !== "/sign-in/email") return;
						// The same for a new password (#423): one that was set since the check ends this session. One that is set
						// after this look ends it itself, in the hook below
						if (await isReplaced(ctx.context, session.userId, ctx.body?.password))
							return refuse("Invalid email or password");
					},
				},
			},
		},
		hooks: {
			// What acts on the session's account does so only for the account the request names (#222). Deleting an account always asks for
			// the password (ADR 0024): Better Auth would otherwise accept a fresh session alone.
			before: createAuthMiddleware(async (ctx) => {
				const countOrRefuse = async (key: string) => {
					if (!(await countAttempt(SignInFailure, key, ACCOUNT_WAITS)))
						throw new APIError("TOO_MANY_REQUESTS", {
							message: "Too many attempts for this account. Please try again in a minute.",
						});
				};
				let sessionUser: { id: string; email: string } | undefined;
				// Without a session there is no account to mix up: Better Auth gives its own answer. Looked up directly:
				// getSessionFromCtx answers "no session" when the database fails too, and that would skip the check.
				if (ACCOUNT_BOUND_PATHS.includes(ctx.path)) {
					const { authCookies, secret: signedWith, internalAdapter } = ctx.context;
					const token = await ctx.getSignedCookie(authCookies.sessionToken.name, signedWith);
					const found = token ? await internalAdapter.findSession(token) : null;
					if (found && found.session.expiresAt > new Date()) sessionUser = found.user;
					const problem =
						sessionUser && accountProblem(ctx.headers?.get(ACCOUNT_HEADER), sessionUser.id);
					if (problem)
						throw new APIError(problem.status === 409 ? "CONFLICT" : "BAD_REQUEST", {
							message: problem.message,
						});
				}
				/** At most so many emails for one address, whether it has an account or not. */
				const countEmailOrRefuse = async (kind: EmailKind, to: string) => {
					const key = keys.emails(kind, to);
					if (!(await countAttempt(NetworkAttempt, key, EMAIL_WAITS[kind])))
						refuseFor(JUST_SENT, await waitFor(NetworkAttempt, key));
				};
				if (ctx.path === "/send-verification-email") {
					// Better Auth would send one for any address without a session
					if (!sessionUser) throw new APIError("UNAUTHORIZED", { message: "Not signed in" });
					const { email: to, ...others }: Record<string, unknown> = ctx.body ?? {};
					if (
						!isAddress(to) ||
						to.toLowerCase() !== sessionUser.email.toLowerCase() ||
						Object.keys(others).length > 0
					)
						throw new APIError("BAD_REQUEST", {
							message: "Only the account's own address is accepted",
						});
					const holder = await ctx.context.internalAdapter.findUserById(sessionUser.id);
					if (!holder?.emailVerified) await countEmailOrRefuse("confirmation", sessionUser.email);
				}
				if (ctx.path === "/request-password-reset") {
					if (ctx.request) resetsSince.set(ctx.request, Date.now());
					const { email: to, ...others }: Record<string, unknown> = ctx.body ?? {};
					// What Better Auth would refuse mustn't count: it would keep the owner waiting without an email
					if (!isAddress(to) || Object.keys(others).length > 0)
						throw new APIError("BAD_REQUEST", { message: "A valid email address is required" });
					// The address is only looked at first, so that asking again too early doesn't count for the whole network. It
					// counts last: once it does, the email goes out, so nobody can keep its owner waiting without one
					const addressWait = await waitFor(NetworkAttempt, keys.emails("reset", to));
					if (addressWait) refuseFor(JUST_SENT, addressWait);
					const key = keys.resets(networkOf(ipOf(ctx.headers)));
					if (!(await countAttempt(NetworkAttempt, key, RESET_NETWORK_WAITS)))
						refuseFor(
							"Too many requests for a new password from this network.",
							await waitFor(NetworkAttempt, key)
						);
					await countEmailOrRefuse("reset", to);
				}
				if (ctx.path === "/reset-password") {
					// Better Auth takes the token from the URL too, which the hosting logs
					if (ctx.query?.token !== undefined)
						throw new APIError("BAD_REQUEST", { message: "The token belongs in the body" });
					const { token, newPassword: chosen }: Record<string, unknown> = ctx.body ?? {};
					if (typeof token === "string" && typeof chosen === "string") {
						const link = await ctx.context.internalAdapter.findVerificationValue(
							`reset-password:${token}`
						);
						const owner = link && (await ctx.context.internalAdapter.findUserById(link.value));
						if (owner && isCommonPassword(chosen, owner.email))
							throw new APIError("BAD_REQUEST", { message: EASY_PASSWORD });
					}
				}
				if (ctx.path === "/delete-user") {
					const password: unknown = ctx.body?.password;
					if (typeof password !== "string" || password.length === 0) {
						throw new APIError("BAD_REQUEST", {
							message: "Password is required to delete the account",
						});
					}
					if (sessionUser && isCheckable(password))
						await countOrRefuse(keys.withSession(sessionUser.id));
				}
				if (ctx.path === "/change-password" && sessionUser) {
					const { currentPassword, newPassword, revokeOtherSessions }: Record<string, unknown> =
						ctx.body ?? {};
					if (revokeOtherSessions !== true)
						throw new APIError("BAD_REQUEST", {
							message: "A new password ends the other sessions: revokeOtherSessions must be true",
						});
					if (typeof newPassword === "string" && isCommonPassword(newPassword, sessionUser.email))
						throw new APIError("BAD_REQUEST", { message: EASY_PASSWORD });
					if (isCheckable(currentPassword) && isAcceptable(newPassword))
						await countOrRefuse(keys.withSession(sessionUser.id));
				}
				// Better Auth checks a name only as a string (and reports a missing one itself); ours is shown to everyone as a
				// published protocol's author, so its length and characters are bounded too. app.ts doesn't forward
				// /update-user (AUTH_PATHS), but the check keeps the rule if it ever does.
				const name: unknown = ctx.body?.name;
				const isNameWrite = ctx.path === "/sign-up/email" || ctx.path === "/update-user";
				if (isNameWrite && typeof name === "string" && !DisplayName.safeParse(name).success) {
					throw new APIError("BAD_REQUEST", { message: NAME_ERROR });
				}
				if (ctx.path === "/sign-up/email") {
					const problem = signUpProblem(ctx.body ?? {});
					if (problem) throw new APIError("BAD_REQUEST", { message: problem });
				}
				const { email, password }: Record<string, unknown> = ctx.body ?? {};
				const ip = ipOf(ctx.headers);
				// An address that is taken counts too, so this also limits asking which addresses have an account
				if (
					ctx.path === "/sign-up/email" &&
					isAttempt(email, password) &&
					isAcceptable(password) &&
					typeof name === "string" &&
					!LOOPBACK.includes(ip)
				) {
					const browser = await ctx.getSignedCookie(SIGN_UP_BROWSER_COOKIE, secret);
					const browserWait = browser ? await waitFor(NetworkAttempt, keys.signUpsOf(browser)) : 0;
					if (browserWait)
						refuseFor("Too many accounts were created from this browser.", browserWait);
					const key = keys.signUps(networkOf(ip));
					if (!(await countAttempt(NetworkAttempt, key, SIGN_UP_WAITS)))
						refuseFor(
							"Too many accounts were created from this network.",
							await waitFor(NetworkAttempt, key)
						);
				}
				if (ctx.path === "/sign-in/email" && isAttempt(email, password)) {
					// The cookie can be another account's, or one's with this address that was deleted since
					const known = await ctx.getSignedCookie(KNOWN_BROWSER_COOKIE, secret);
					const found = known ? await ctx.context.internalAdapter.findUserByEmail(email) : null;
					const isKnown = !!found && known === (await knownValue(ctx.context, found.user.id));
					if (isKnown) return countOrRefuse(keys.knownBrowser(found.user.id));
					// The network's wait comes first, so that a blocked one doesn't keep everyone else waiting
					const key = keys.network(email, networkOf(ip));
					const refuseNetwork = (wait: number) =>
						refuseFor(
							"Too many wrong passwords for this account from your network. You can still log in from another network, or in a browser where you have logged in before.",
							wait
						);
					const wait = await waitFor(NetworkAttempt, key);
					if (wait) refuseNetwork(wait);
					await countOrRefuse(keys.address(email));
					if (!(await countAttempt(NetworkAttempt, key, NETWORK_WAITS)))
						refuseNetwork(await waitFor(NetworkAttempt, key));
				}
			}),
			after: createAuthMiddleware(async (ctx) => {
				if (ctx.path === "/request-password-reset" && ctx.request) {
					const since = resetsSince.get(ctx.request);
					if (since !== undefined)
						await setTimeout(Math.max(0, since + resetAnswerMs - Date.now()));
				}
				if (isAPIError(ctx.context.returned)) return;
				if (ctx.path === "/delete-user")
					ctx.setCookie(KNOWN_BROWSER_COOKIE, "", { ...knownBrowserCookie, maxAge: 0 });
				// Better Auth's own code reads at most 100 sessions, with the expired ones, so it can leave some (#423)
				if (ctx.path === "/revoke-other-sessions" && ctx.context.session)
					await endOtherSessions(ctx.context.session.session);
				const { user, session } = ctx.context.newSession ?? {};
				if (!user || !session) return;
				// First: the password is replaced already, also when the rest fails
				if (ctx.path === "/change-password") logReplacedPassword(user.id);
				const known = await knownValue(ctx.context, user.id);
				if (ctx.path === "/change-password") {
					// A sign-in with the old password can have stored its session while the transaction ran
					await endOtherSessions(session);
					// Whoever could read the user's mail could otherwise still undo the change
					await forgetResetLinks(user.id);
					await forgetAttempts(keys.withSession(user.id), keys.knownBrowser(user.id)).catch(
						logForgetting
					);
				} else if (["/sign-in/email", "/sign-up/email"].includes(ctx.path)) {
					// A right password, or a new account: from now on this browser's attempts count apart from everyone else's
					const sent = await ctx.getSignedCookie(KNOWN_BROWSER_COOKIE, secret);
					const counted = sent === known ? keys.knownBrowser(user.id) : keys.address(user.email);
					await forgetAttempts(counted).catch(logForgetting);
					const ip = ipOf(ctx.headers);
					if (sent !== known)
						await forgetNetworkAttempts(keys.network(user.email, networkOf(ip))).catch(
							logForgetting
						);
					if (ctx.path === "/sign-up/email" && !LOOPBACK.includes(ip)) {
						const browser =
							(await ctx.getSignedCookie(SIGN_UP_BROWSER_COOKIE, secret)) || randomUUID();
						await countAttempt(NetworkAttempt, keys.signUpsOf(browser), SIGN_UP_WAITS).catch(
							(err: unknown) =>
								logger.error({ err, component: "better-auth" }, "Counting a new account failed")
						);
						await ctx.setSignedCookie(SIGN_UP_BROWSER_COOKIE, browser, secret, {
							...knownBrowserCookie,
							maxAge: SIGN_UP_BROWSER_SECONDS,
						});
					}
					// The new password's cookie isn't for a browser that had the old one
					if (
						ctx.path === "/sign-in/email" &&
						(await isReplaced(ctx.context, user.id, ctx.body?.password))
					)
						return;
				} else return;
				await ctx.setSignedCookie(KNOWN_BROWSER_COOKIE, known, secret, {
					...knownBrowserCookie,
					maxAge: KNOWN_BROWSER_SECONDS,
				});
			}),
		},
		telemetry: { enabled: false },
		// Errors that aren't Better Auth's own (a database failure, a failed beforeDelete) are rethrown to app.ts, so they
		// reach our error handler: logged through pino, answered with the JSON 500. Its own errors stay its responses.
		onAPIError: { throw: true },
		// Through pino (JSON lines, redaction) at the same levels. Messages only: arguments can hold request data.
		logger: {
			level: "warn",
			log: (level, message, ...args: unknown[]) => {
				const isHarmless = REFUSAL.test(message) || isDuplicateSignUp(message, args[0]);
				// A refusal ends with the address that was sent, of any length and with its query
				const text = REFUSAL.test(message) ? message.split(":")[0] : message;
				logger[isHarmless ? "warn" : level]({ component: "better-auth" }, text);
			},
		},
	});
}

export type Auth = ReturnType<typeof buildAuth>;

/**
 * Better Auth for an app. It is built on first use, because it needs Mongoose's connection, and the app is built
 * before server.ts (or a test) connects.
 */
export function createAuthProvider(options: AuthOptions): () => Auth {
	let auth: Auth | undefined;
	return () => (auth ??= buildAuth(options));
}

export interface SessionUser {
	id: string;
	name: string;
}

/**
 * The signed-in user from the session cookie. Throws 401 without a valid session. It doesn't renew the session: Better
 * Auth does that once a day, and here the browser wouldn't get the new cookie. The client asks for the session itself.
 */
export async function sessionUser(getAuth: () => Auth, req: Request): Promise<SessionUser> {
	const session = await getAuth().api.getSession({
		headers: fromNodeHeaders(req.headers),
		query: { disableRefresh: true },
	});
	if (!session) throw new HttpError(401, "unauthorized", "Not signed in");
	return { id: session.user.id, name: session.user.name };
}
