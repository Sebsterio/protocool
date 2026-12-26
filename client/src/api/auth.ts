// The client's door to Better Auth (ADR 0024): the vanilla client (no React hooks; the auth context calls it), wrapped
// so a failure throws the same ApiError that call() throws, and the alerts keep working. The session
// lives in an httpOnly cookie; nothing here (or anywhere in the client) holds a token.
import { ApiError } from "@/api/call";
import { ACCOUNT_HEADER } from "@app/shared";
import type { ErrorCode } from "@app/shared";
import { createAuthClient } from "better-auth/client";

export const authClient = createAuthClient({
	// The client's own origin: the API is served from it (production) or proxied through it (dev server).
	baseURL: typeof window === "undefined" ? "http://localhost" : window.location.origin,
	basePath: "/api/auth",
	// Look fetch up at call time, not at import time, like call() does (tests replace it).
	fetchOptions: { customFetchImpl: (...args: Parameters<typeof fetch>) => fetch(...args) },
});

export interface SessionUser {
	id: string;
	name: string;
	/** The account's email address, only while nobody has confirmed it (A-37). */
	unconfirmedEmail?: string;
}

/** The user as the server sends them. */
interface AuthUser {
	id: string;
	name: string;
	email?: string;
	emailVerified?: boolean;
}

interface AuthFailure {
	status: number;
	statusText?: string;
	code?: string;
	message?: string;
	/** Our own server's body, for what doesn't reach Better Auth. */
	error?: { message?: string };
}

const codeForStatus = (status: number): ErrorCode => {
	if (status === 400 || status === 422) return "bad_request";
	if (status === 401) return "unauthorized";
	if (status === 403) return "forbidden";
	if (status === 404) return "not_found";
	if (status === 409) return "conflict";
	if (status === 429) return "too_many_requests";
	return "internal";
};

// Better Auth's `{ code, message }` error becomes the contract's `{ error: { code, message } }` body.
const toApiError = (failure: AuthFailure): ApiError =>
	new ApiError(failure.status, {
		error: {
			code: codeForStatus(failure.status),
			message:
				failure.message ||
				failure.error?.message ||
				failure.statusText ||
				`Request failed with status ${failure.status}`,
		},
	});

// A network failure throws out of fetch itself; Better Auth's fetch returns an error for HTTP failures.
export const unwrap = <T>(
	result: { data: T; error: null } | { data: null; error: AuthFailure }
): T => {
	if (result.error) throw toApiError(result.error);
	return result.data;
};

const userOf = ({ id, name, email, emailVerified }: AuthUser): SessionUser => ({
	id,
	name,
	unconfirmedEmail: emailVerified === false ? email : undefined,
});
const toUser = (data: { user?: AuthUser } | null): SessionUser => {
	if (!data?.user) throw new ApiError(500);
	return userOf(data.user);
};

/** As long as a sync request. The lookups that wait for a hanging one would hang with it (#297). */
export const SESSION_TIMEOUT_MS = 30_000;

/** The sign-in or sign-up that is under way. Never rejects. */
let starting: Promise<void> | null = null;
/** The session lookups that are out. */
const lookups = new Set<AbortController>();
const OVERTAKEN = new Error("A sign-in has started since");

/**
 * Runs a sign-in or a sign-up. The answer to a lookup from before it can delete the session cookie, whoever's it is by
 * then. So the lookups that are out are aborted, and new ones wait until this one is done (#345), but not for one that
 * hangs.
 */
function startSession<T>(request: () => Promise<T>): Promise<T> {
	const overtake = () => {
		for (const lookup of lookups) lookup.abort(OVERTAKEN);
	};
	overtake();
	const run = request();
	// Again once it has succeeded: one that is out by then was sent with the old cookie, after the time ran out below
	run.then(overtake, () => undefined);
	const done: Promise<void> = settled(run, SESSION_TIMEOUT_MS).then(() => {
		if (starting === done) starting = null;
	});
	starting = done;
	return run;
}

/** Resolves when the promise settles, or after that time. */
const settled = (promise: Promise<unknown>, ms: number): Promise<void> =>
	new Promise((resolve) => {
		const timer = setTimeout(resolve, ms);
		const end = () => {
			clearTimeout(timer);
			resolve();
		};
		promise.then(end, end);
	});

// The forms pass their whole state (including fields the call doesn't take), so only the named fields are sent.
export async function signUp({
	name,
	email,
	password,
}: {
	name: string;
	email: string;
	password: string;
}): Promise<SessionUser> {
	return startSession(async () =>
		toUser(unwrap(await authClient.signUp.email({ name, email, password })))
	);
}

export async function signIn({
	email,
	password,
}: {
	email: string;
	password: string;
}): Promise<SessionUser> {
	return startSession(async () =>
		toUser(unwrap(await authClient.signIn.email({ email, password })))
	);
}

/** The account a request is meant for, and how long it may take: the server refuses it (409) when the session is another one's by now (#222). */
export const meantFor = (userId: string, signal = AbortSignal.timeout(SESSION_TIMEOUT_MS)) => ({
	headers: { [ACCOUNT_HEADER]: userId },
	signal,
});

/** Ends the session, if it is still this user's. */
export async function signOut(userId: string, signal?: AbortSignal): Promise<void> {
	unwrap(await authClient.signOut({ fetchOptions: meantFor(userId, signal) }));
}

/** The signed-in user, or null when there is no session. During a sign-in or a sign-up, the answer comes after it. */
export async function getSession(): Promise<SessionUser | null> {
	while (starting) await starting;
	// By hand, because AbortSignal.any is too new for some of the browsers that the build supports
	const lookup = new AbortController();
	const timeout = AbortSignal.timeout(SESSION_TIMEOUT_MS);
	timeout.addEventListener("abort", () => lookup.abort(timeout.reason));
	lookups.add(lookup);
	try {
		const data = unwrap(await authClient.getSession({ fetchOptions: { signal: lookup.signal } }));
		lookedUpAt = Date.now();
		return data?.user ? userOf(data.user) : null;
	} catch (error) {
		if (lookup.signal.reason === OVERTAKEN) return getSession();
		throw error;
	} finally {
		lookups.delete(lookup);
	}
}

/** When the server last answered a session lookup; the page's load makes one. */
let lookedUpAt = Date.now();
/** Longer than this after the last lookup, `keepSession` makes one. */
export const KEEP_SESSION_MS = 12 * 60 * 60_000;

/**
 * Keeps the session of an app that stays open: it ends 7 days after the last renewal, and the server renews it, at most
 * once a day, only when it is looked up (ADR 0024). The sync calls this while it works. Never rejects: when the session
 * is gone, the next sync says so.
 */
export async function keepSession(): Promise<void> {
	if (Math.abs(Date.now() - lookedUpAt) < KEEP_SESSION_MS) return;
	await getSession().catch(() => undefined);
}

/** Deletes the account of the session, if it is still this user's. */
export async function deleteAccount(password: string, userId: string): Promise<void> {
	unwrap(await authClient.deleteUser({ password, fetchOptions: meantFor(userId) }));
}

/**
 * Sets a new password and logs the user out everywhere else. The server replaces this browser's session too, so it is a
 * new start like a sign-in: the answer to a lookup with the old one could delete the new cookie.
 */
export async function changePassword(
	{ password, newPassword }: { password: string; newPassword: string },
	userId: string
): Promise<void> {
	await startSession(async () =>
		unwrap(
			await authClient.changePassword({
				currentPassword: password,
				newPassword,
				revokeOtherSessions: true,
				fetchOptions: meantFor(userId),
			})
		)
	);
}

/** Ends the user's sessions on every other device and browser. */
export async function signOutElsewhere(userId: string): Promise<void> {
	unwrap(await authClient.revokeOtherSessions({ fetchOptions: meantFor(userId) }));
}
