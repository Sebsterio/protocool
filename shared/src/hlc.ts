// The hybrid logical clock (ADR 0020): formatting and parsing stamps, the clock a device keeps, the server's clamp and
// the newer-than check. The server uses it in step 9 and the client in step 10.
import { HLC_MAX_DRIFT_MS, Hlc } from "./sync.ts";

export interface HlcParts {
	wall: number;
	counter: number;
	node: string;
}

const MAX_WALL = 999_999_999_999_999;
const MAX_COUNTER = 99_999;
const NODE = /^[0-9a-f]{16}$/;

/** Builds a stamp. Throws when a part is out of range. */
export function formatHlc({ wall, counter, node }: HlcParts): Hlc {
	if (!Number.isInteger(wall) || wall < 0 || wall > MAX_WALL)
		throw new RangeError("HLC wall out of range");
	if (!Number.isInteger(counter) || counter < 0 || counter > MAX_COUNTER)
		throw new RangeError("HLC counter out of range");
	if (!NODE.test(node)) throw new RangeError("HLC node must be 16 lowercase hex digits");
	return `${String(wall).padStart(15, "0")}:${String(counter).padStart(5, "0")}:${node}`;
}

/** Splits a stamp into its parts. Throws on a string that isn't a stamp. */
export function parseHlc(hlc: string): HlcParts {
	if (!Hlc.safeParse(hlc).success) throw new TypeError("Not a valid HLC stamp");
	const [wall = "", counter = "", node = ""] = hlc.split(":");
	return { wall: Number(wall), counter: Number(counter), node };
}

export interface Clock {
	/** A stamp for a local event, newer than every stamp this clock issued or received. */
	tick(): Hlc;
	/** Merges a stamp received from another device. */
	receive(remote: Hlc): void;
	/** The newest stamp issued or merged, or null before the first event. */
	last(): Hlc | null;
}

/**
 * The stamp for a local event (a tick): newer than `last` and at least `nowMs`. Pure, so a caller that keeps `last` in a
 * transaction (the client's `meta.clock`) can stamp without holding a clock in memory.
 */
export function nextHlc(last: Hlc | null, node: string, nowMs: number): Hlc {
	const prev = last ? parseHlc(last) : null;
	const wall = Math.max(prev?.wall ?? 0, nowMs);
	const counter = prev && wall === prev.wall ? prev.counter + 1 : 0;
	return formatHlc({ wall, counter, node });
}

/**
 * The new "last" stamp after receiving `remote` from another device (a receive): newer than `last`, than `remote` and
 * at least `nowMs`, carrying this device's `node`. Throws when the result is out of range.
 */
export function mergeHlc(last: Hlc | null, remote: Hlc, node: string, nowMs: number): Hlc {
	const prev = last ? parseHlc(last) : null;
	const theirs = parseHlc(remote);
	const prevWall = prev?.wall ?? -1;
	const wall = Math.max(prevWall, theirs.wall, nowMs);
	let counter: number;
	if (wall === prevWall && wall === theirs.wall)
		counter = Math.max(prev?.counter ?? 0, theirs.counter) + 1;
	else if (wall === prevWall) counter = (prev?.counter ?? 0) + 1;
	else if (wall === theirs.wall) counter = theirs.counter + 1;
	else counter = 0;
	return formatHlc({ wall, counter, node });
}

export function createClock(node: string, now: () => number = Date.now): Clock {
	let last: Hlc | null = null;

	return {
		tick() {
			// Assign after formatting succeeded, so a range error leaves the state unchanged.
			const stamp = nextHlc(last, node, now());
			last = stamp;
			return stamp;
		},
		receive(remote) {
			last = mergeHlc(last, remote, node, now());
		},
		last: () => last,
	};
}

/** Cuts a stamp whose wall time is more than `maxDriftMs` past the server's clock back to that limit. */
export function clampHlc(
	hlc: Hlc,
	serverNowMs: number,
	maxDriftMs: number = HLC_MAX_DRIFT_MS
): Hlc {
	const parts = parseHlc(hlc);
	const limit = serverNowMs + maxDriftMs;
	return parts.wall > limit ? formatHlc({ ...parts, wall: limit }) : hlc;
}

/** True when nothing is stored, or `incoming` sorts after `stored`. Equal is false (a duplicate). */
export function isNewer(incoming: Hlc, stored: Hlc | null | undefined): boolean {
	return stored == null || incoming > stored;
}
