// The endpoint contract (ADR 0023): health and the public library. POST /api/sync is declared in sync.ts. Auth is
// Better Auth's own endpoints under /api/auth/* (ADR 0024), outside this contract. The old log, program, programs and
// programs-list endpoints were retired in M4 step 11.
//
// Request objects use z.object (unknown keys are stripped) or z.strictObject (unknown keys are a 400).
import { LIBRARY_PAGE, Uuid, endpoint } from "./contract.ts";
import { OwnPublished, ProtocolData, ProtocolId, ProtocolSummary, PublicProtocol } from "./sync.ts";
import { z } from "./zod.ts";

export const health = endpoint({
	method: "GET",
	path: "/api/health",
	auth: "none",
	request: {},
	response: { status: 200, body: z.object({ status: z.literal("ok") }) },
});

// Public library (step 9) -------------------------------------------------------------------------------------------

const LibraryQuery = z
	.object({
		limit: z.coerce
			.number()
			.int()
			.min(1)
			.max(LIBRARY_PAGE + 1)
			.default(LIBRARY_PAGE),
		before: z.iso.datetime().optional(),
		beforeId: Uuid.optional(),
	})
	.refine(({ before, beforeId }) => (before === undefined) === (beforeId === undefined), {
		message: "before and beforeId belong together",
		path: ["beforeId"],
	});

/**
 * Newest first. `before` and `beforeId` are the `publishedAt` and `id` of the last protocol the client has: the answer
 * starts after it, also when newer ones were published since or that one is gone. A client that asks for one more than it
 * shows learns whether more are left.
 */
export const listSummaries = endpoint({
	method: "GET",
	path: "/api/library/summaries",
	auth: "none",
	request: { query: LibraryQuery },
	// So the library can be up to a minute out of date (ADR 0031)
	response: { status: 200, body: z.array(ProtocolSummary), maxAgeSeconds: 60 },
});

/** One published protocol, whole. An update gives it another id (P-36), so after that, or once it is gone, this is a 404. */
export const getPublished = endpoint({
	method: "GET",
	path: "/api/library/:id",
	auth: "none",
	request: { params: z.object({ id: Uuid }) },
	response: { status: 200, body: PublicProtocol, maxAgeSeconds: 60 },
});

/**
 * The list with whole protocols, for apps from before `listSummaries` (#481) that haven't updated yet. The app doesn't use it
 * any more. Without a query it is the first page, which clients from before M6 ask for.
 */
export const listLibrary = endpoint({
	method: "GET",
	path: "/api/library",
	auth: "none",
	request: { query: LibraryQuery },
	response: { status: 200, body: z.array(PublicProtocol), maxAgeSeconds: 60 },
});

/** The account's own protocols in the library, newest first (P-36). */
export const listOwnPublished = endpoint({
	method: "GET",
	path: "/api/library/mine",
	auth: "required",
	request: {},
	response: {
		status: 200,
		body: z.strictObject({
			published: z.array(OwnPublished),
			/** How many there can be at the same time; null without a limit. */
			max: z.int().nullable(),
		}),
	},
});

/** Takes one of the account's own protocols out of the library (P-36); 404 for any other. */
export const unpublish = endpoint({
	method: "DELETE",
	path: "/api/library/:id",
	auth: "required",
	request: { params: z.object({ id: Uuid }) },
	response: { status: 204, body: null },
});

/**
 * The published copy gets a new id (target ids are kept); the author is the session user's name. The server publishes
 * only the visible targets (P-31) and the sources as sent. A protocol with no visible target (P-31) or with a source
 * that disallows republishing (P-32) is refused (400), and so is one that is too large (P-31), by
 * the handler, whose message the user sees.
 *
 * With `protocolId`, publishing the same protocol again updates its copy (P-36). The copy gets a new id then too: what others
 * saved under the old one is theirs, and the update is something they can save. So trying again after a lost answer makes
 * no second copy, and sending what is published already changes nothing.
 */
export const publishToLibrary = endpoint({
	method: "POST",
	path: "/api/library",
	auth: "required",
	request: {
		body: z.strictObject({
			protocol: ProtocolData.refine(
				(protocol) => protocol.sources.every((source) => source.allowRepublish),
				{
					message: "A source doesn't allow republishing",
					path: ["sources"],
				}
			).refine((protocol) => protocol.targets.some((target) => !target.hidden), {
				message: "A protocol with no visible target can't be published",
				path: ["targets"],
			}),
			allowRepublish: z.boolean(),
			/** Missing from apps from before #481: each of their publications is another copy. */
			protocolId: ProtocolId.optional(),
		}),
	},
	response: { status: 201, body: z.strictObject({ id: Uuid }) },
});
