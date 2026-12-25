// route(): the one way an endpoint is mounted (ADR 0023 and its addendum). It reads an endpoint object from the shared
// contract and runs, in order:
//   1. the Origin check on unsafe methods (403 `forbidden`, also when Origin is missing): CSRF;
//   2. the session check for `auth: "required"` (401 `unauthorized`);
//   3. for the same endpoints, the account the request is meant for (ACCOUNT_HEADER) against the session's user (400
//      `bad_request` when it is missing, 409 `conflict` when it is another one);
//   4. the rate limit (429 `too_many_requests`, #134): the account's, or for a public endpoint the address's (also of a
//      reader who is signed in), except for the health check, which the platform must always get;
//   5. a body that isn't JSON (415 `unsupported_media_type`), then Zod parsing of params, query and body (400
//      `bad_request` with `fields`);
//   6. the endpoint's own guard, if it has one (the switch for publishing);
//   7. the handler, which gets only the parsed values and the session's user id, and returns the response body.
// Outside production, the answer is checked against the contract's response schema before it is sent.
import {
	ACCOUNT_HEADER,
	type BodyOf,
	type Endpoint,
	type ParamsOf,
	type QueryOf,
	type ResponseOf,
	UNSAFE_METHODS,
	endpoints,
} from "@app/shared";
import type { Express, NextFunction, Request, Response } from "express";
import type { z } from "zod";

import { type Auth, type SessionUser, accountProblem, sessionUser } from "./auth.ts";
import { HttpError } from "./middleware/errors.ts";
import { networkOf } from "./rate-limit.ts";

/** What a handler receives. `userId` is set only for `auth: "required"`, and only from the session. */
export interface RouteInput<E extends Endpoint> {
	params: ParamsOf<E>;
	query: QueryOf<E>;
	body: BodyOf<E>;
	userId: E["auth"] extends "required" ? string : undefined;
	/** The signed-in user (id and display name), for `auth: "required"`. */
	user: E["auth"] extends "required" ? SessionUser : undefined;
}

/** Returns the success body. `undefined` is an empty body with the contract's status. */
export type Handler<E extends Endpoint> = (
	input: RouteInput<E>
) => Promise<ResponseOf<E> | NoBody<E>> | ResponseOf<E> | NoBody<E>;

/** An endpoint whose answer is empty (or may be) lets its handler return nothing. */
type NoBody<E extends Endpoint> = undefined extends ResponseOf<E> ? void : never;

/** `guard` throws to refuse a request that is fine otherwise. What has to wait before the work starts belongs there. */
export type Route = <const E extends Endpoint>(
	endpoint: E,
	handler: Handler<E>,
	guard?: () => Promise<void>
) => void;

export interface RouteOptions {
	/** The app's own origin (`new URL(APP_URL).origin`): the only `Origin` accepted on unsafe methods. */
	appOrigin: string;
	/** Check each answer against the contract (development and tests; off in production to save the cost). */
	checkResponses: boolean;
	/** Better Auth, for the session. */
	getAuth: () => Auth;
	/** Counts a request of this account, and throws when it has made too many. */
	limitRate: (userId: string) => void;
	/** The same for a request to a public endpoint, by its IP address. */
	limitAnonymous: (network: string) => void;
}

/** At most this many failing paths are named in a 400 (ErrorBody.fields). */
const MAX_FIELDS = 20;
/** A longer path segment is cut to this length. */
const MAX_SEGMENT = 40;

/** Whether the request has a body that isn't JSON: it is refused with a 415 instead of read as an empty one. */
export const hasOtherBody = (req: Request): boolean =>
	(Number(req.headers["content-length"] ?? 0) > 0 ||
		req.headers["transfer-encoding"] !== undefined) &&
	!req.is("application/json");

/** Builds the route() for an app. */
export function createRoute(
	app: Express,
	{ appOrigin, checkResponses, getAuth, limitRate, limitAnonymous }: RouteOptions
): Route {
	return (endpoint, handler, guard) => {
		const { method, path, auth, request, response } = endpoint;

		const run = async (req: Request, res: Response) => {
			// 1. CSRF: a browser always sends Origin on these methods, so a missing one is refused too.
			if (UNSAFE_METHODS.has(method) && req.get("origin") !== appOrigin) {
				throw new HttpError(403, "forbidden", "Cross-origin request refused");
			}

			// 2. The session (Better Auth's cookie).
			const user = auth === "required" ? await sessionUser(getAuth, req) : undefined;

			// 3. The account the client means: a stale tab sends another account's data with this session's cookie (#222).
			const problem = user && accountProblem(req.get(ACCOUNT_HEADER), user.id);
			if (problem) throw new HttpError(problem.status, problem.code, problem.message);

			// 4. The rate limit
			if (user) limitRate(user.id);
			else if (path !== endpoints.health.path) limitAnonymous(networkOf(req.ip));

			if (request.body && hasOtherBody(req))
				throw new HttpError(415, "unsupported_media_type", "Unsupported media type");

			// 5. The input. Express 5's req.query is a getter, so the parsed values go to the handler, not back onto req.
			const issues: string[] = [];
			const params = parse(request.params, req.params, "params", issues);
			const query = parse(request.query, req.query, "query", issues);
			let body: unknown;
			if (request.body) body = parse(request.body, req.body ?? {}, "", issues);
			else if (!isEmpty(req.body)) issues.push("body");
			if (issues.length) throw badRequest(issues);

			// 6. Before the next check, because it can wait for the database
			await guard?.();

			// It took too long, and the client has its answer (limitTime): what it may try again mustn't happen twice
			if (res.headersSent) return;

			// 7. The handler.
			// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the parsed parts are `unknown` per endpoint; the schemas just validated them as this endpoint's input
			const result = await handler({ params, query, body, userId: user?.id, user } as RouteInput<
				typeof endpoint
			>);

			if (res.headersSent) return; // as above

			if (response.body === null) {
				if (checkResponses && result !== undefined) {
					throw new Error(
						`${method} ${path}: the handler returned a body, but the contract declares none`
					);
				}
				return void res.status(response.status).end();
			}
			if (checkResponses) checkResponse(response.body, result, `${method} ${path}`);
			if (response.maxAgeSeconds !== undefined)
				res.set("Cache-Control", `public, max-age=${response.maxAgeSeconds}`);
			else if (auth === "required") res.set("Cache-Control", "no-store"); // what is the account's stays out of the browser
			res.status(response.status).json(result);
		};

		// Express 5 forwards a rejected promise to the error handler.
		// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- toLowerCase() returns string; Express's app has one function per lowercase method
		const lower = method.toLowerCase() as Lowercase<typeof method>;
		app[lower](path, (req: Request, res: Response, _next: NextFunction) => run(req, res));
	};
}

/** Parses one part of the request, or records its failing paths (prefixed, e.g. `query.limit`) and returns undefined. */
function parse(
	schema: z.ZodType | undefined,
	value: unknown,
	prefix: string,
	issues: string[]
): unknown {
	if (!schema) return undefined;
	const result = schema.safeParse(value);
	if (result.success) return result.data;
	for (const issue of result.error.issues) {
		// A path segment can be a key the client sent (a record key): a rejected key becomes `*`, and a long segment is
		// cut, so `fields` names where the problem is without echoing what was sent.
		const path = issue.path.map(String);
		if (issue.code === "invalid_key" && path.length) path[path.length - 1] = "*";
		const cut = path.map((s) => (s.length > MAX_SEGMENT ? `${s.slice(0, MAX_SEGMENT)}…` : s));
		const parts = [prefix, ...cut].filter(Boolean);
		issues.push(parts.length ? parts.join(".") : "body");
	}
	return undefined;
}

/** A 400 naming the failing paths (sorted, unique, at most MAX_FIELDS), never the values that were sent. */
function badRequest(issues: string[]): HttpError {
	const fields = [...new Set(issues)].sort().slice(0, MAX_FIELDS);
	return new HttpError(400, "bad_request", `Invalid fields: ${fields.join(", ")}`, fields);
}

/** No body: nothing parsed, or an empty JSON object (what most clients send with a bodiless POST or DELETE). */
function isEmpty(body: unknown): boolean {
	if (body === undefined) return true;
	return (
		typeof body === "object" &&
		body !== null &&
		!Array.isArray(body) &&
		Object.keys(body).length === 0
	);
}

/**
 * Checks the answer as it will go over the wire (after JSON serialisation, so Dates are ISO strings). A mismatch is a
 * server fault: a 500 that names the endpoint and the failing paths in the log.
 */
function checkResponse(schema: z.ZodType, result: unknown, name: string): void {
	const wire: unknown = result === undefined ? undefined : JSON.parse(JSON.stringify(result));
	const checked = schema.safeParse(wire);
	if (!checked.success) {
		const paths = checked.error.issues.map((i) => i.path.join(".") || "(root)").join(", ");
		throw new Error(`${name}: the answer doesn't match the contract (${paths})`);
	}
}
