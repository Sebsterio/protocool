import { HttpError } from "./middleware/errors.ts";

const WINDOW_MS = 60_000;

/**
 * Counts each account's requests in fixed windows of a minute, and throws 429 beyond `max`. In memory: it costs no
 * database write per sync, but each server instance counts for itself and a restart starts over. That is enough to slow
 * down a runaway client; what an account can store is limited in the database (limits.ts).
 */
export function createRateLimiter(max: number): (userId: string) => void {
	let windowStart = 0;
	const counts = new Map<string, number>();
	return (userId) => {
		const now = Date.now();
		// One window for everyone, so the map is emptied each minute and can't grow. A clock set back starts a new one too.
		if (now - windowStart >= WINDOW_MS || now < windowStart) {
			windowStart = now;
			counts.clear();
		}
		const count = (counts.get(userId) ?? 0) + 1;
		counts.set(userId, count);
		if (count > max)
			throw new HttpError(
				429,
				"too_many_requests",
				"Too many requests. Please try again in a minute."
			);
	};
}
