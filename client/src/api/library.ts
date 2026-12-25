// The public library (ADR 0023). The browser keeps its answers for a minute (`maxAgeSeconds` in the contract).
import { endpoints } from "@app/shared";
import type { BodyOf, QueryOf } from "@app/shared";

import { call } from "./call.ts";

/** This tab has published something, so an answer from before that would look as if it had failed. */
let hasPublished = false;

export const listLibrary = (query: QueryOf<typeof endpoints.listLibrary>) =>
	call(endpoints.listLibrary, { query, cache: hasPublished ? "no-cache" : undefined });

/** A request that hangs would hold up a new password too, which waits for the account's other requests. */
const PUBLISH_TIMEOUT_MS = 30_000;

export async function publishToLibrary(
	account: string,
	body: BodyOf<typeof endpoints.publishToLibrary>
) {
	const signal = AbortSignal.timeout(PUBLISH_TIMEOUT_MS);
	const published = await call(endpoints.publishToLibrary, { account, body, signal });
	hasPublished = true;
	return published;
}
