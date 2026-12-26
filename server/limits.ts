// The one place for the numbers that limit what an account, an address or a request may use (ADR 0038), so that a single
// account can't fill the database or the public library (#134). To change a limit, change it here: it goes live with the
// next release. There are no environment variables or admin page for them, on purpose.
//
// What an account may store and publish depends on its tier (TIERS). V2 brings more of them: add them here. The other
// limits protect the service, so they are the same for everyone.
//
// Not here: the sizes that the client checks too (shared/src: SYNC_LIMITS and the schemas), and Better Auth's limits per
// IP address (auth.ts).

export interface AccountLimits {
	/** Synced data, tombstones included. */
	maxSyncBytes: number;
	/** Publications and updates together in any 24 hours. Unpublishing gives nothing back. */
	maxPublishedPerDay: number;
	/** Protocols in the library at the same time (P-31). */
	maxPublished: number;
}

/**
 * The limits of each tier. An account's tier is the field `tier` of its `user` document. Only the owner of the app sets it, in the
 * database (docs/RUNBOOK.md): no request can, and the repo doesn't say who has which.
 */
export const TIERS = {
	/** Every account without a tier. Ten entries a day for five years take about half of the storage. */
	standard: { maxSyncBytes: 20_000_000, maxPublishedPerDay: 10, maxPublished: 5 },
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

/**
 * Emails for one address. For a new password the wait stays short, because a stranger can ask for one for any address, and
 * must not keep its owner from getting one. Only the account itself asks for a confirmation, maybe with a stranger's
 * address, so that wait grows to a day.
 */
export const EMAIL_WAITS: Record<"confirmation" | "reset", Waits> = {
	confirmation: [MINUTE, 10 * MINUTE, HOUR, DAY],
	reset: [MINUTE, 5 * MINUTE, 15 * MINUTE, HOUR],
};

/** The wait after an email to confirm an address that couldn't be sent. */
export const FAILED_EMAIL_WAIT_MS = MINUTE;

/** Requests for a new password from one network, for any address: 5 are free. */
export const RESET_NETWORK_WAITS: Waits = [0, 0, 0, 0, MINUTE, 10 * MINUTE, HOUR, DAY];

/** Emails a day by kind, over all accounts. Together they stay below the 100 a day of Resend's free plan. */
export const EMAILS_PER_DAY = { confirmation: 55, reset: 40 };

/** How long a link in an email works, in seconds. */
export const CONFIRMATION_SECONDS = 24 * 60 * 60;
export const RESET_SECONDS = 60 * 60;

/** How long the email provider may take. */
export const EMAIL_TIMEOUT_MS = 5000;

/**
 * Each answer to a request for a new password takes this long, so that the time doesn't tell whether the address has an
 * account. Longer than sending an email takes at worst.
 */
export const RESET_ANSWER_MS = EMAIL_TIMEOUT_MS + 500;

/** The server keeps the first page of the library for this long, so that many readers cost one read. */
export const LIBRARY_CACHE_MS = 60_000;

/**
 * A request without an answer by now gets a 503: before the client gives up on a sync (30 s) and the platform ends the
 * request (60 s). What it was doing may still go through.
 */
export const ANSWER_TIMEOUT_MS = 25_000;
