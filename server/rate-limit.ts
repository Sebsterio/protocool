import { isIPv6 } from "node:net";

import { HttpError } from "./middleware/errors.ts";

const WINDOW_MS = 60_000;

/**
 * Counts the requests of each `key` (an account, or an address) in fixed windows of a minute, and throws 429 beyond `max`. In memory: it costs no
 * database write per sync, but each server instance counts for itself and a restart starts over. That is enough to slow
 * down a runaway client; what an account can store is limited in the database (limits.ts).
 */
export function createRateLimiter(max: number): (key: string) => void {
	let windowStart = 0;
	const counts = new Map<string, number>();
	return (key) => {
		const now = Date.now();
		// One window for everyone, so the map is emptied each minute and can't grow. A clock set back starts a new one too.
		if (now - windowStart >= WINDOW_MS || now < windowStart) {
			windowStart = now;
			counts.clear();
		}
		const count = (counts.get(key) ?? 0) + 1;
		counts.set(key, count);
		if (count > max)
			throw new HttpError(
				429,
				"too_many_requests",
				"Too many requests. Please try again in a minute."
			);
	};
}

/** The address that requests are counted under. One IPv6 user has a whole /64 network, so that counts as one. */
export function networkOf(ip = ""): string {
	if (!isIPv6(ip) || ip.includes(".")) return ip; // also an IPv4 address written as ::ffff:192.0.2.1
	const [head = "", tail] = ip.split("::");
	const groups = head === "" ? [] : head.split(":");
	const after = tail ? tail.split(":") : [];
	// "::" stands for as many zeros as are missing
	if (tail !== undefined) while (groups.length + after.length < 8) groups.push("0");
	return [...groups, ...after]
		.slice(0, 4)
		.map((group) => parseInt(group, 16).toString(16))
		.join(":");
}
