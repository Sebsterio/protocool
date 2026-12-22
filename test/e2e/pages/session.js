import { expect } from "@playwright/test";

// What another tab does to the browser's session, without a page: requests that share a context's cookies. They need the
// Origin a browser sends. Better Auth limits sign-ups and sign-ins per client IP, so each request announces its own
// (fixtures.js does the same for pages, from another range).
let nextIp = 0;
const headers = (baseURL) => {
	nextIp += 1;
	return { origin: new URL(baseURL).origin, "x-forwarded-for": `10.200.0.${nextIp}` };
};

/** Creates an account without touching any page's session. Returns the user, to log in with. */
export async function createUser(request, baseURL, prefix) {
	const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
	const user = {
		name: `${prefix} ${stamp}`,
		email: `${prefix.toLowerCase()}-${stamp}@example.com`,
		password: "secret-pass-2",
	};
	const response = await request.post("/api/auth/sign-up/email", {
		headers: headers(baseURL),
		data: user,
	});
	expect(response.status()).toBe(200);
	return { ...user, id: (await response.json()).user.id };
}

/** Replaces the session of every page in the context with this user's, as signing in in another tab does. */
export async function replaceSession(context, baseURL, { email, password }) {
	const response = await context.request.post("/api/auth/sign-in/email", {
		headers: headers(baseURL),
		data: { email, password },
	});
	expect(response.status()).toBe(200);
}

/** The id of the user the context is signed in as; null without a session. */
export async function sessionUserId(context) {
	const response = await context.request.get("/api/auth/get-session");
	return (await response.json())?.user.id ?? null;
}
