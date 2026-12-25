// The public library (ADR 0023). The browser keeps its answers for a while (`maxAgeSeconds` in the contract).
import { endpoints } from "@app/shared";
import type { BodyOf, QueryOf } from "@app/shared";

import { NO_ANSWER, call, isApiError } from "./call.ts";

/** This tab has published something, or has tried to, so an answer from before that would look as if it had failed. */
let hasPublished = false;

export const listSummaries = (query: QueryOf<typeof endpoints.listSummaries>) =>
	call(endpoints.listSummaries, { query, cache: hasPublished ? "no-cache" : undefined });

export const getPublished = (id: string) => call(endpoints.getPublished, { params: { id } });

/** A request that hangs would hold up a new password too, which waits for the account's other requests. */
const PUBLISH_TIMEOUT_MS = 30_000;

const MAYBE_PUBLISHED =
	"The server didn't answer, so your protocol may or may not be published. Look in the public list before you try again.";

export async function publishToLibrary(
	account: string,
	body: BodyOf<typeof endpoints.publishToLibrary>
) {
	const signal = AbortSignal.timeout(PUBLISH_TIMEOUT_MS);
	try {
		return await call(endpoints.publishToLibrary, { account, body, signal });
	} catch (error) {
		if (isApiError(error)) throw error;
		// A second copy couldn't be taken back either (P-31)
		throw new Error(navigator.onLine ? MAYBE_PUBLISHED : NO_ANSWER, { cause: error });
	} finally {
		hasPublished = true; // or perhaps it has
	}
}
