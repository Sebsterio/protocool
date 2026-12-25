// The one place for the numbers that limit what an account, an address or a request may use (ADR 0038), so that a single
// account can't fill the database or the public library (#134). To change a limit, change it here: it goes live with the
// next release. There are no environment variables or admin page for them, on purpose.
//
// Today every account has the same limits. V2 brings several tiers. Then what an account may store and publish
// (MAX_SYNC_BYTES, MAX_PUBLISHED_PER_DAY, MAX_PUBLISHED) depends on its tier, and the tiers' numbers are in this file.
// The other limits protect the service, so they stay the same for everyone.
//
// Not here: the sizes that the client checks too (shared/src: SYNC_LIMITS and the schemas), and Better Auth's limits per
// IP address (auth.ts).

/** Synced data per account, tombstones included. Ten entries a day for five years take about half of it. */
export const MAX_SYNC_BYTES = 20_000_000;

/** Counted for each record on top of its data and its memory of clamped stamps: its other fields and its index entries. */
export const RECORD_OVERHEAD_BYTES = 300;

/** Published copies per account in any 24 hours, and in total (v1 has no unpublish, P-31). */
export const MAX_PUBLISHED_PER_DAY = 10;
export const MAX_PUBLISHED = 50;

/** Requests per account and minute, over all endpoints that need a session, Better Auth's own excepted. */
export const MAX_REQUESTS_PER_MINUTE = 300;

/** Requests to the public endpoints per IP address (IPv6: per /64 network) and minute, signed in or not. A gym or an office can share one. */
export const MAX_ANONYMOUS_REQUESTS_PER_MINUTE = 120;

/** Wrong passwords in a row for one email address or account without a delay, then the first delay, which doubles, and the longest. */
export const FREE_SIGN_IN_ATTEMPTS = 10;
export const SIGN_IN_DELAY_MS = 5000;
export const SIGN_IN_DELAY_MAX_MS = 60_000;

/** The server keeps the first page of the library for this long, so that many readers cost one read. */
export const LIBRARY_CACHE_MS = 60_000;

/**
 * A request without an answer by now gets a 503: before the client gives up on a sync (30 s) and the platform ends the
 * request (60 s). What it was doing may still go through.
 */
export const ANSWER_TIMEOUT_MS = 25_000;
