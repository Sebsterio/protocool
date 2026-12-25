// The endpoint contract (ADR 0023, addendum of 2026-12-04). Each endpoint is one plain object: method, path, auth, the
// request schemas (params, query, body) and the success response. The server's route() and the client's call() read the
// same object, so a request and its handler can't drift apart.
// Approved on #93 (2026-12-04).
import { z } from "./zod.ts";

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Unsafe methods: route() checks `Origin` against APP_URL for these (CSRF, second line after SameSite cookies). */
export const UNSAFE_METHODS: ReadonlySet<Method> = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * - "required": the handler runs only with a signed-in user, and receives that user's id from the session (never from
 *   the request). Anything else gets 401 `unauthorized`.
 * - "none": public. The handler gets no user, even if the request has a session.
 */
export type Auth = "required" | "none";

/**
 * The request header that names the account a request is meant for: the id of the user the tab works for. Every
 * `auth: "required"` endpoint needs it, and so do Better Auth's sign-out and account deletion. The browser sends whatever
 * session cookie it holds now, which another tab may have replaced; the server refuses the request (409 `conflict`)
 * when the two differ (#222). It never grants anything: the user always comes from the session.
 */
export const ACCOUNT_HEADER = "x-protocool-account";

/** Any Zod schema. Request parts are objects; a response body can be any schema. */
type Schema = z.ZodType;

export interface Endpoint {
	method: Method;
	/** Express 5 path syntax, always absolute (`/api/...`, #44). `:name` segments must appear in `request.params`. */
	path: `/api/${string}`;
	auth: Auth;
	request: {
		params?: z.ZodObject;
		query?: z.ZodObject;
		/** Omitted: the endpoint takes no body, and route() rejects a non-empty one with 400. */
		body?: Schema;
	};
	/**
	 * The success answer only. Errors share one shape for every endpoint (ErrorBody), so they aren't declared here.
	 * `body: null` means an empty body (e.g. 204, or today's bare 200/201).
	 */
	response: {
		status: 200 | 201 | 204;
		body: Schema | null;
		/** Anyone may keep the answer for this long without asking again. Only for an answer that is the same for everyone. */
		maxAgeSeconds?: number;
	};
}

/** Declares an endpoint and keeps its literal types, so route() and call() infer params, query, body and response. */
export const endpoint = <const E extends Endpoint>(e: E): E => e;

// ------------------------------------------------------------------------------------------------------------------
// Inferred types for route() and call()

type Infer<S> = S extends z.ZodType ? z.infer<S> : undefined;

export type ParamsOf<E extends Endpoint> = Infer<E["request"]["params"]>;
export type QueryOf<E extends Endpoint> = Infer<E["request"]["query"]>;
export type BodyOf<E extends Endpoint> = Infer<E["request"]["body"]>;
type SuccessBody<E extends Endpoint> = E["response"]["body"] extends z.ZodType
	? z.infer<E["response"]["body"]>
	: undefined;
export type ResponseOf<E extends Endpoint> = SuccessBody<E>;

// ------------------------------------------------------------------------------------------------------------------
// Errors: one shape for every endpoint (step 6 built it; this adds `fields` for validation failures)

export const ErrorCode = z.enum([
	"bad_request", // 400: invalid input; `fields` lists the failing paths
	"unauthorized", // 401: no session (auth: "required")
	"forbidden", // 403: signed in but not allowed, or a cross-origin unsafe request (CSRF)
	"not_found", // 404
	"conflict", // 409: the session is another account's than the one the request names (ACCOUNT_HEADER)
	"payload_too_large", // 413
	"unsupported_media_type", // 415
	"too_many_requests", // 429 (Better Auth's limiter, and an account's own limits: server/limits.ts)
	"internal", // 500
	"unavailable", // 503 (health)
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ErrorBody = z.object({
	error: z.object({
		code: ErrorCode,
		message: z.string(),
		/**
		 * Validation failures, and changes that don't fit in the account's storage: the failing paths, dot-joined (`targets.2.name`, `query.limit`), at most 20. Paths
		 * only, never the values that were sent.
		 */
		fields: z.array(z.string()).max(20).optional(),
	}),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

// ------------------------------------------------------------------------------------------------------------------
// Building blocks

/** Client-generated record ids (ADR 0021): UUIDs, except the fixed ids `standard` and `settings`. */
export const Uuid = z.uuid();

/** The public library shows this many protocols at a time (P-9). */
export const LIBRARY_PAGE = 20;

/**
 * A page of the library ends with the protocol that brings its JSON to this many characters, so a page of very large
 * protocols holds fewer. About 20 ordinary ones take a third of it.
 */
export const LIBRARY_PAGE_CHARACTERS = 250_000;

/** Whether an answer reached that size. Then more protocols may follow, however few it holds. */
export const isFullLibraryPage = (protocols: readonly unknown[]): boolean =>
	protocols.reduce<number>((sum, protocol) => sum + JSON.stringify(protocol).length, 0) >=
	LIBRARY_PAGE_CHARACTERS;
