// The client's one way to talk to the API (ADR 0023): a typed fetch wrapper that reads the same endpoint objects as the
// server's route(). It adds no response validation; the server owns that.
import { ACCOUNT_HEADER } from "@app/shared";
import type { BodyOf, Endpoint, ErrorBody, ParamsOf, QueryOf, ResponseOf } from "@app/shared";

/** A non-2xx answer. `body` is the parsed ErrorBody when the server sent one. */
export class ApiError extends Error {
	status: number;
	body?: ErrorBody;

	constructor(status: number, body?: ErrorBody) {
		super(body?.error?.message ?? `Request failed with status ${status}`);
		this.name = "ApiError";
		this.status = status;
		this.body = body;
	}
}

/** No answer: offline, or the server can't be reached. The browser's own text ("Failed to fetch") says little. */
export const NO_ANSWER = "Can't reach the server. Check your connection and try again.";

const isUnanswered = (error: unknown) =>
	error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError");

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

/** For an endpoint that needs a session: the id of the user the request is meant for (ACCOUNT_HEADER, #222). */
type AccountInput<E extends Endpoint> = E["auth"] extends "required"
	? { account: string }
	: { account?: undefined };

type CallInput<E extends Endpoint> = AccountInput<E> & {
	params?: ParamsOf<E>;
	query?: QueryOf<E>;
	body?: BodyOf<E>;
	/** Aborts the request (e.g. `AbortSignal.timeout(ms)`); the fetch then rejects, like a network failure. */
	signal?: AbortSignal;
	/** How the browser's HTTP cache is used: "no-cache" asks the server whether a kept answer is still right. */
	cache?: RequestCache;
};

const buildPath = (path: string, params: object = {}): string =>
	path.replace(/:(\w+)/g, (_, name: string) => {
		const value: unknown = Reflect.get(params, name);
		if (value === undefined || value === null)
			throw new Error(`Missing path parameter "${name}" for ${path}`);
		// "", "." and ".." would collapse the URL to another endpoint (e.g. a "." id would turn /api/things/:id into /api/things).
		const text = String(value);
		if (text === "" || text === "." || text === "..")
			throw new Error(`Invalid path parameter "${name}" for ${path}`);
		return encodeURIComponent(text);
	});

export async function call<E extends Endpoint>(
	endpoint: E,
	...[input]: E["auth"] extends "required" ? [CallInput<E>] : [CallInput<E>?]
): Promise<ResponseOf<E>> {
	let url = buildPath(endpoint.path, input?.params);
	if (input?.query) {
		const search = new URLSearchParams(
			Object.entries(input.query).map(([k, v]) => [k, String(v)])
		).toString();
		if (search) url += "?" + search;
	}

	const headers: Record<string, string> = {};
	if (input?.body !== undefined) headers["Content-Type"] = "application/json";
	if (input?.account !== undefined) headers[ACCOUNT_HEADER] = input.account;

	// The session is an httpOnly cookie (ADR 0024); `credentials` sends it. No auth header is ever added by hand.
	const answer = async () => {
		const res = await fetch(url, {
			method: endpoint.method,
			headers,
			body: input?.body !== undefined ? JSON.stringify(input.body) : undefined,
			credentials: "same-origin",
			signal: input?.signal,
			cache: input?.cache,
		});
		return { res, text: await res.text() };
	};
	// fetch rejects with a TypeError without an answer, and with a TimeoutError when `AbortSignal.timeout` ends it. Another
	// abort keeps its own error
	const { res, text } = await answer().catch((error: unknown) => {
		throw isUnanswered(error) ? new Error(NO_ANSWER, { cause: error }) : error;
	});

	if (!res.ok) {
		let body: ErrorBody | undefined;
		try {
			body = JSON.parse(text);
		} catch {
			body = undefined;
		}
		if (typeof body !== "object" || body === null) body = undefined;
		throw new ApiError(res.status, body);
	}

	// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a body-less answer is `undefined`, which ResponseOf<E> (generic) cannot be proven to allow
	if (res.status === 204 || text === "") return undefined as ResponseOf<E>;
	return JSON.parse(text);
}
