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
}

interface AuthFailure {
	status: number;
	statusText?: string;
	code?: string;
	message?: string;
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
				failure.message || failure.statusText || `Request failed with status ${failure.status}`,
		},
	});

// A network failure throws out of fetch itself; Better Auth's fetch returns an error for HTTP failures.
const unwrap = <T>(result: { data: T; error: null } | { data: null; error: AuthFailure }): T => {
	if (result.error) throw toApiError(result.error);
	return result.data;
};

const toUser = (data: { user?: { id: string; name: string } } | null): SessionUser => {
	if (!data?.user) throw new ApiError(500);
	return { id: data.user.id, name: data.user.name };
};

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
	return toUser(unwrap(await authClient.signUp.email({ name, email, password })));
}

export async function signIn({
	email,
	password,
}: {
	email: string;
	password: string;
}): Promise<SessionUser> {
	return toUser(unwrap(await authClient.signIn.email({ email, password })));
}

/** The account a request is meant for: the server refuses it (409) when the session is another one's by now (#222). */
const meantFor = (userId: string) => ({ headers: { [ACCOUNT_HEADER]: userId } });

/** Ends the session, if it is still this user's. */
export async function signOut(userId: string, signal?: AbortSignal): Promise<void> {
	unwrap(await authClient.signOut({ fetchOptions: { ...meantFor(userId), signal } }));
}

/** As long as a sync request. The lookups that wait for a hanging one would hang with it (#297). */
const SESSION_TIMEOUT_MS = 30_000;

/** The signed-in user, or null when there is no session. */
export async function getSession(): Promise<SessionUser | null> {
	const signal = AbortSignal.timeout(SESSION_TIMEOUT_MS);
	const data = unwrap(await authClient.getSession({ fetchOptions: { signal } }));
	return data?.user ? { id: data.user.id, name: data.user.name } : null;
}

/** Deletes the account of the session, if it is still this user's. */
export async function deleteAccount(password: string, userId: string): Promise<void> {
	unwrap(await authClient.deleteUser({ password, fetchOptions: meantFor(userId) }));
}
