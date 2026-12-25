// The public library (ADR 0023). The browser keeps its answers for a while (`maxAgeSeconds` in the contract).
import { endpoints } from "@app/shared";
import type { BodyOf, QueryOf } from "@app/shared";

import { NO_ANSWER, call, isApiError } from "./call.ts";

/** This tab has changed what is published, or has tried to, so an answer from before that would look as if it had failed. */
let hasChanged = false;

export const listSummaries = (query: QueryOf<typeof endpoints.listSummaries>) =>
	call(endpoints.listSummaries, { query, cache: hasChanged ? "no-cache" : undefined });

export const getPublished = (id: string) => call(endpoints.getPublished, { params: { id } });

/** A request that hangs would hold up a new password too, which waits for the account's other requests. */
const TIMEOUT_MS = 30_000;

const MAYBE_PUBLISHED =
	"The server didn't answer, so your protocol may or may not be published. You can try again: that makes no second copy.";

export async function publishToLibrary(
	account: string,
	body: BodyOf<typeof endpoints.publishToLibrary>
) {
	const signal = AbortSignal.timeout(TIMEOUT_MS);
	try {
		return await call(endpoints.publishToLibrary, { account, body, signal });
	} catch (error) {
		if (isApiError(error)) throw error;
		throw new Error(navigator.onLine ? MAYBE_PUBLISHED : NO_ANSWER, { cause: error });
	} finally {
		hasChanged = true; // or perhaps it has
	}
}

export const listOwnPublished = (account: string) =>
	call(endpoints.listOwnPublished, { account, signal: AbortSignal.timeout(TIMEOUT_MS) });

export async function unpublish(account: string, id: string) {
	const signal = AbortSignal.timeout(TIMEOUT_MS);
	try {
		await call(endpoints.unpublish, { account, params: { id }, signal });
	} finally {
		hasChanged = true;
	}
}
