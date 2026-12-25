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

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * What an attempt is followed by: the first number is the wait after the first attempt, and so on; the last one holds from
 * then on. A day after the last attempt it starts over.
 */
export type Waits = readonly [number, ...number[]];

/** Wrong passwords in a row for one email address or account, from anywhere: 10 are free, then the wait doubles up to a minute. */
export const ACCOUNT_WAITS: Waits = [
	...([0, 0, 0, 0, 0, 0, 0, 0, 0] as const),
	...[5, 10, 20, 40, 60].map((seconds) => seconds * SECOND),
];

/** The same from one network: 5 are free, 5 more have to wait a minute each, and then it is blocked for a day. */
export const NETWORK_WAITS: Waits = [0, 0, 0, 0, MINUTE, MINUTE, MINUTE, MINUTE, MINUTE, DAY];

/** New accounts from one network, and from one browser: 3 are free. A gym or a mobile provider can share one network. */
export const SIGN_UP_WAITS: Waits = [0, 0, MINUTE, 10 * MINUTE, HOUR, DAY];

/** The server keeps the first page of the library for this long, so that many readers cost one read. */
export const LIBRARY_CACHE_MS = 10_000;

/**
 * A request without an answer by now gets a 503: before the client gives up on a sync (30 s) and the platform ends the
 * request (60 s). What it was doing may still go through.
 */
export const ANSWER_TIMEOUT_MS = 25_000;
