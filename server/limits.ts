// The one place for the numbers that limit what an account, an address or a request may use (ADR 0038), so that a single
// account can't fill the database or the public library (#134). To change a limit, change it here: it goes live with the
// next release. There are no environment variables or admin page for them, on purpose.
//
<<<<<<< HEAD
// What an account may store and publish depends on its tier (TIERS). V2 brings more of them: add them here. The other
// limits protect the service, so they are the same for everyone.
=======
// Today every account has the same limits. V2 brings several tiers. Then what an account may store and publish
// (MAX_SYNC_BYTES, MAX_PUBLISHED_PER_DAY, MAX_PUBLISHED) depends on its tier, and the tiers' numbers are in this file.
// The other limits protect the service, so they stay the same for everyone.
>>>>>>> origin/main
//
// Not here: the sizes that the client checks too (shared/src: SYNC_LIMITS and the schemas), and Better Auth's limits per
// IP address (auth.ts).

export interface AccountLimits {
	/** Synced data, tombstones included. */
	maxSyncBytes: number;
	/** Published copies in any 24 hours. */
	maxPublishedPerDay: number;
	/** Published copies in total (v1 has no unpublish, P-31). */
	maxPublished: number;
}

/**
 * The limits of each tier. An account's tier is the field `tier` of its `user` document. Only the owner of the app sets it, in the
 * database (docs/RUNBOOK.md): no request can, and the repo doesn't say who has which.
 */
export const TIERS = {
	/** Every account without a tier. Ten entries a day for five years take about half of the storage. */
	standard: { maxSyncBytes: 20_000_000, maxPublishedPerDay: 10, maxPublished: 50 },
	/** For the owner's own accounts. The whole database still has only 512 MB. */
	unlimited: { maxSyncBytes: Infinity, maxPublishedPerDay: Infinity, maxPublished: Infinity },
} satisfies Record<string, AccountLimits>;

/** The limits of an account by its `tier`. A name that isn't in TIERS, such as a misspelt one, gives the standard limits. */
export const limitsOf = (tier: unknown): AccountLimits =>
	typeof tier === "string" && Object.hasOwn(TIERS, tier)
		? // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- hasOwn has just checked it
			TIERS[tier as keyof typeof TIERS]
		: TIERS.standard;

/** Counted for each record on top of its data and its memory of clamped stamps: its other fields and its index entries. */
export const RECORD_OVERHEAD_BYTES = 300;

/** Requests per account and minute, over all endpoints that need a session, Better Auth's own excepted. */
export const MAX_REQUESTS_PER_MINUTE = 300;

/** Requests to the public endpoints per IP address (IPv6: per /64 network) and minute, signed in or not. A gym or an office can share one. */
export const MAX_ANONYMOUS_REQUESTS_PER_MINUTE = 120;

/** Wrong passwords in a row for one email address or account without a delay, then the first delay, which doubles, and the longest. */
export const FREE_SIGN_IN_ATTEMPTS = 10;
export const SIGN_IN_DELAY_MS = 5000;
export const SIGN_IN_DELAY_MAX_MS = 60_000;

/** The server keeps the first page of the library for this long, so that many readers cost one read. */
export const LIBRARY_CACHE_MS = 10_000;

/**
 * A request without an answer by now gets a 503: before the client gives up on a sync (30 s) and the platform ends the
 * request (60 s). What it was doing may still go through.
 */
export const ANSWER_TIMEOUT_MS = 25_000;
