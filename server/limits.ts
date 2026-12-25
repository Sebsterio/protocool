// What one account may use (#134), so that a single account can't fill the database or the public library,
// and how long a request may take.

/** Synced data per account, tombstones included. Ten entries a day for five years take about half of it. */
export const MAX_SYNC_BYTES = 20_000_000;

/** Counted for each record on top of its data and its memory of clamped stamps: its other fields and its index entries. */
export const RECORD_OVERHEAD_BYTES = 300;

/** Published copies per account in any 24 hours, and in total (v1 has no unpublish, P-31). */
export const MAX_PUBLISHED_PER_DAY = 10;
export const MAX_PUBLISHED = 50;

/** Requests per account and minute, over all endpoints that need a session, Better Auth's own excepted. */
export const MAX_REQUESTS_PER_MINUTE = 300;

/**
 * A request without an answer by now gets a 503: before the client gives up on a sync (30 s) and the platform ends the
 * request (60 s). What it was doing may still go through.
 */
export const ANSWER_TIMEOUT_MS = 25_000;
