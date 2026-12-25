// The public library (ADR 0023). The browser keeps its answers for a minute (`maxAgeSeconds` in the contract).
import { endpoints } from "@app/shared";
import type { BodyOf, QueryOf } from "@app/shared";

import { call } from "./call.ts";

/** This tab has published something, so an answer from before that would look as if it had failed. */
let hasPublished = false;

export const listLibrary = (query: QueryOf<typeof endpoints.listLibrary>) =>
	call(endpoints.listLibrary, { query, cache: hasPublished ? "no-cache" : undefined });

export async function publishToLibrary(
	account: string,
	body: BodyOf<typeof endpoints.publishToLibrary>
) {
	const published = await call(endpoints.publishToLibrary, { account, body });
	hasPublished = true;
	return published;
}
