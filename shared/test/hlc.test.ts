// The hybrid logical clock (M4 step 9, ADR 0020): stamp format, the clock's rules, the server's clamp and the newer-than
// check. Spike A's clock-skew scenario 6 is at the end, at unit level; the API-level scenarios are in test/api/sync.test.js.
import {
	HLC_MAX_DRIFT_MS,
	Hlc,
	clampHlc,
	createClock,
	formatHlc,
	isNewer,
	mergeHlc,
	nextHlc,
	parseHlc,
} from "@app/shared";
import { describe, expect, it } from "vitest";

const NODE_A = "0123456789abcdef";
const NODE_B = "fedcba9876543210";
const T = 1_796_358_870_123;
const MAX_WALL = 999_999_999_999_999;

/** A clock whose `now` the test controls. */
function clockAt(node: string, start: number) {
	let now = start;
	const clock = createClock(node, () => now);
	return {
		clock,
		set: (ms: number) => {
			now = ms;
		},
	};
}

describe("formatHlc and parseHlc", () => {
	it("formats the documented example: wall to 15 digits, counter to 5", () => {
		expect(formatHlc({ wall: 1_796_358_870_123, counter: 2, node: "9f3c1a7be2d04c55" })).toBe(
			"001796358870123:00002:9f3c1a7be2d04c55"
		);
		expect(formatHlc({ wall: 0, counter: 0, node: NODE_A })).toBe(
			`000000000000000:00000:${NODE_A}`
		);
	});

	it("accepts the largest parts", () => {
		const hlc = formatHlc({ wall: MAX_WALL, counter: 99_999, node: NODE_A });
		expect(hlc).toBe(`999999999999999:99999:${NODE_A}`);
		expect(Hlc.safeParse(hlc).success).toBe(true);
	});

	it("round-trips format and parse", () => {
		for (const parts of [
			{ wall: T, counter: 0, node: NODE_A },
			{ wall: T, counter: 41, node: NODE_B },
			{ wall: 0, counter: 99_999, node: NODE_A },
			{ wall: MAX_WALL, counter: 0, node: NODE_B },
		]) {
			expect(parseHlc(formatHlc(parts))).toEqual(parts);
		}
		const hlc = `001796358870123:00002:9f3c1a7be2d04c55`;
		expect(formatHlc(parseHlc(hlc))).toBe(hlc);
	});

	it("parses to numbers, not strings", () => {
		const parts = parseHlc(formatHlc({ wall: T, counter: 7, node: NODE_A }));
		expect(typeof parts.wall).toBe("number");
		expect(typeof parts.counter).toBe("number");
		expect(parts.node).toBe(NODE_A);
	});

	it.each([
		["a negative wall", { wall: -1, counter: 0, node: NODE_A }],
		["a wall of 16 digits", { wall: MAX_WALL + 1, counter: 0, node: NODE_A }],
		["a negative counter", { wall: T, counter: -1, node: NODE_A }],
		["a counter of 6 digits", { wall: T, counter: 100_000, node: NODE_A }],
		["a node in upper case", { wall: T, counter: 0, node: "0123456789ABCDEF" }],
		["a node that is too short", { wall: T, counter: 0, node: "0123456789abcde" }],
		["a node that is too long", { wall: T, counter: 0, node: "0123456789abcdef0" }],
		["a node that is not hex", { wall: T, counter: 0, node: "0123456789abcdeg" }],
		["an empty node", { wall: T, counter: 0, node: "" }],
	])("formatHlc throws on %s", (_name, parts) => {
		expect(() => formatHlc(parts)).toThrow();
	});

	it.each([
		["an empty string", ""],
		["text", "not a stamp"],
		["a missing node", "001796358870123:00002"],
		["a short wall", "01796358870123:00002:9f3c1a7be2d04c55"],
		["a short counter", "001796358870123:0002:9f3c1a7be2d04c55"],
		["an upper-case node", "001796358870123:00002:9F3C1A7BE2D04C55"],
		["a short node", "001796358870123:00002:9f3c1a7be2d04c5"],
		["a different separator", "001796358870123-00002-9f3c1a7be2d04c55"],
		["trailing text", "001796358870123:00002:9f3c1a7be2d04c55 "],
	])("parseHlc throws on %s", (_name, text) => {
		expect(() => parseHlc(text)).toThrow();
	});

	it("string order is time order: wall first, then counter, then node", () => {
		const stamps = [
			formatHlc({ wall: 999, counter: 99_999, node: NODE_B }),
			formatHlc({ wall: 1000, counter: 0, node: NODE_A }),
			formatHlc({ wall: 1000, counter: 1, node: NODE_A }),
			formatHlc({ wall: 1000, counter: 1, node: NODE_B }),
			formatHlc({ wall: 1001, counter: 0, node: NODE_A }),
		];
		expect([...stamps].sort()).toEqual(stamps);
	});
});

describe("createClock: tick", () => {
	it("has no last stamp before the first event, then the stamp it issued", () => {
		const { clock } = clockAt(NODE_A, T);
		expect(clock.last()).toBeNull();
		const first = clock.tick();
		expect(first).toBe(formatHlc({ wall: T, counter: 0, node: NODE_A }));
		expect(clock.last()).toBe(first);
	});

	it("counts within one millisecond", () => {
		const { clock } = clockAt(NODE_A, T);
		expect([clock.tick(), clock.tick(), clock.tick()]).toEqual([
			formatHlc({ wall: T, counter: 0, node: NODE_A }),
			formatHlc({ wall: T, counter: 1, node: NODE_A }),
			formatHlc({ wall: T, counter: 2, node: NODE_A }),
		]);
	});

	it("resets the counter when the wall advances", () => {
		const { clock, set } = clockAt(NODE_A, T);
		clock.tick();
		clock.tick();
		set(T + 1);
		expect(clock.tick()).toBe(formatHlc({ wall: T + 1, counter: 0, node: NODE_A }));
		expect(clock.tick()).toBe(formatHlc({ wall: T + 1, counter: 1, node: NODE_A }));
	});

	it("keeps the last wall and counts on when the system clock steps back", () => {
		const { clock, set } = clockAt(NODE_A, T);
		clock.tick();
		set(T - 5000);
		expect(clock.tick()).toBe(formatHlc({ wall: T, counter: 1, node: NODE_A }));
		expect(clock.tick()).toBe(formatHlc({ wall: T, counter: 2, node: NODE_A }));
	});

	it("stamps carry the clock's node and are valid stamps", () => {
		const { clock } = clockAt(NODE_B, T);
		for (let i = 0; i < 5; i++) {
			const hlc = clock.tick();
			expect(Hlc.safeParse(hlc).success).toBe(true);
			expect(parseHlc(hlc).node).toBe(NODE_B);
		}
	});

	it("stamps are strictly increasing as strings, whatever the system clock does", () => {
		const { clock, set } = clockAt(NODE_A, T);
		// A fixed pseudo-random walk of the system clock: forward, backward and still.
		let seed = 12345;
		const stamps: string[] = [];
		for (let i = 0; i < 1000; i++) {
			seed = (seed * 1103515245 + 12345) % 2 ** 31;
			set(T + ((seed >> 8) % 41) - 20);
			stamps.push(clock.tick());
		}
		for (let i = 1; i < stamps.length; i++) expect(stamps[i] > stamps[i - 1]).toBe(true);
	});

	it("uses Date.now by default", () => {
		const clock = createClock(NODE_A);
		const before = Date.now();
		const hlc = clock.tick();
		const after = Date.now();
		const { wall } = parseHlc(hlc);
		expect(wall).toBeGreaterThanOrEqual(before);
		expect(wall).toBeLessThanOrEqual(after);
	});

	it("throws when the counter would pass 99999", () => {
		const { clock } = clockAt(NODE_A, T);
		for (let i = 0; i <= 99_999; i++) clock.tick();
		expect(clock.last()).toBe(formatHlc({ wall: T, counter: 99_999, node: NODE_A }));
		expect(() => clock.tick()).toThrow();
	});
});

describe("createClock: receive", () => {
	it("remote ahead of the clock and of now: takes the remote wall with the remote counter plus one", () => {
		const { clock } = clockAt(NODE_A, T);
		clock.tick();
		const remote = formatHlc({ wall: T + 5000, counter: 3, node: NODE_B });
		clock.receive(remote);
		const next = clock.tick();
		expect(next).toBe(formatHlc({ wall: T + 5000, counter: 5, node: NODE_A }));
		expect(isNewer(next, remote)).toBe(true);
	});

	it("remote behind the clock and now: the counter goes on from the clock's last stamp", () => {
		const { clock, set } = clockAt(NODE_A, T);
		clock.tick();
		clock.tick();
		set(T - 100);
		clock.receive(formatHlc({ wall: T - 3000, counter: 9, node: NODE_B }));
		expect(clock.tick()).toBe(formatHlc({ wall: T, counter: 3, node: NODE_A }));
	});

	it("last wall equals the remote wall: the larger counter plus one", () => {
		const a = clockAt(NODE_A, T);
		a.clock.tick();
		a.clock.tick(); // counter 1
		a.clock.receive(formatHlc({ wall: T, counter: 7, node: NODE_B }));
		expect(a.clock.tick()).toBe(formatHlc({ wall: T, counter: 9, node: NODE_A }));

		const b = clockAt(NODE_A, T);
		b.clock.tick();
		b.clock.tick(); // counter 1
		b.clock.receive(formatHlc({ wall: T, counter: 0, node: NODE_B }));
		expect(b.clock.tick()).toBe(formatHlc({ wall: T, counter: 3, node: NODE_A }));
	});

	it("now ahead of the clock and the remote: the wall moves to now and the counter resets", () => {
		const { clock, set } = clockAt(NODE_A, T);
		clock.tick();
		set(T + 10_000);
		clock.receive(formatHlc({ wall: T + 2000, counter: 4, node: NODE_B }));
		expect(clock.tick()).toBe(formatHlc({ wall: T + 10_000, counter: 1, node: NODE_A }));
	});

	it("the remote wall equals now and is ahead of the clock: the remote counter plus one", () => {
		const { clock } = clockAt(NODE_A, T);
		clock.receive(formatHlc({ wall: T, counter: 4, node: NODE_B }));
		expect(clock.tick()).toBe(formatHlc({ wall: T, counter: 6, node: NODE_A }));
	});

	it("works on a clock that has issued nothing yet", () => {
		const { clock } = clockAt(NODE_A, T);
		const remote = formatHlc({ wall: T + 1000, counter: 0, node: NODE_B });
		clock.receive(remote);
		expect(isNewer(clock.tick(), remote)).toBe(true);
	});

	it("whatever was received, the next stamp is newer than it", () => {
		const { clock, set } = clockAt(NODE_A, T);
		const remotes = [
			formatHlc({ wall: T + 90_000, counter: 99, node: NODE_B }),
			formatHlc({ wall: T - 90_000, counter: 99, node: NODE_B }),
			formatHlc({ wall: T, counter: 0, node: NODE_B }),
			formatHlc({ wall: T + 90_000, counter: 100, node: NODE_B }),
		];
		for (const remote of remotes) {
			set(T + 5);
			clock.receive(remote);
			expect(isNewer(clock.tick(), remote)).toBe(true);
		}
	});

	it("throws when the counter would pass 99999", () => {
		const { clock } = clockAt(NODE_A, T);
		expect(() => clock.receive(formatHlc({ wall: T, counter: 99_999, node: NODE_B }))).toThrow();
	});

	it("throws on a string that is not a stamp", () => {
		const { clock } = clockAt(NODE_A, T);
		expect(() => clock.receive("not a stamp")).toThrow();
	});
});

describe("clampHlc", () => {
	const server = T;

	it("limits the drift to 60 seconds by default", () => {
		expect(HLC_MAX_DRIFT_MS).toBe(60_000);
	});

	it("a wall more than the limit ahead is cut back to server time plus the limit, counter and node kept", () => {
		const ahead = formatHlc({ wall: server + 3_600_000, counter: 17, node: NODE_B });
		const clamped = clampHlc(ahead, server);
		expect(clamped).toBe(formatHlc({ wall: server + 60_000, counter: 17, node: NODE_B }));
		expect(Hlc.safeParse(clamped).success).toBe(true);
	});

	it("one millisecond past the limit is cut back", () => {
		const hlc = formatHlc({ wall: server + 60_001, counter: 2, node: NODE_A });
		expect(clampHlc(hlc, server)).toBe(
			formatHlc({ wall: server + 60_000, counter: 2, node: NODE_A })
		);
	});

	it("a wall exactly at the limit, within it, or in the past is returned unchanged", () => {
		for (const wall of [server + 60_000, server + 59_999, server, server - 3_600_000, 0]) {
			const hlc = formatHlc({ wall, counter: 5, node: NODE_A });
			expect(clampHlc(hlc, server)).toBe(hlc);
		}
	});

	it("takes the limit as a third argument", () => {
		const hlc = formatHlc({ wall: server + 10_000, counter: 1, node: NODE_A });
		expect(clampHlc(hlc, server, 5000)).toBe(
			formatHlc({ wall: server + 5000, counter: 1, node: NODE_A })
		);
		expect(clampHlc(hlc, server, 10_000)).toBe(hlc);
	});
});

describe("isNewer", () => {
	const stored = formatHlc({ wall: T, counter: 3, node: NODE_A });

	it("is true when nothing is stored", () => {
		expect(isNewer(stored, null)).toBe(true);
		expect(isNewer(stored, undefined)).toBe(true);
	});

	it("is true for a later wall or counter, false for an earlier one", () => {
		expect(isNewer(formatHlc({ wall: T + 1, counter: 0, node: NODE_A }), stored)).toBe(true);
		expect(isNewer(formatHlc({ wall: T, counter: 4, node: NODE_A }), stored)).toBe(true);
		expect(isNewer(formatHlc({ wall: T - 1, counter: 99_999, node: NODE_B }), stored)).toBe(false);
		expect(isNewer(formatHlc({ wall: T, counter: 2, node: NODE_B }), stored)).toBe(false);
	});

	it("is false for the same stamp: a duplicate", () => {
		expect(isNewer(stored, stored)).toBe(false);
	});

	it("breaks a tie on wall and counter by node", () => {
		const low = formatHlc({ wall: T, counter: 3, node: "aaaaaaaaaaaaaaaa" });
		const high = formatHlc({ wall: T, counter: 3, node: "bbbbbbbbbbbbbbbb" });
		expect(isNewer(high, low)).toBe(true);
		expect(isNewer(low, high)).toBe(false);
	});
});

describe("clock skew (spike A, scenario 6, at unit level)", () => {
	it("a clock 10 minutes behind still produces stamps newer than what it received", () => {
		const a = clockAt(NODE_A, T);
		const b = clockAt(NODE_B, T - 600_000);
		const fromA = [a.clock.tick(), a.clock.tick(), a.clock.tick()];

		// Without having received anything, B's stamp is 10 minutes older than A's.
		const stale = createClock(NODE_B, () => T - 600_000).tick();
		expect(isNewer(stale, fromA[2])).toBe(false);

		for (const stamp of fromA) b.clock.receive(stamp);
		const edits = [b.clock.tick(), b.clock.tick()];
		for (const edit of edits) expect(isNewer(edit, fromA[2])).toBe(true);
		expect(isNewer(edits[1], edits[0])).toBe(true);
		// The wall stays at A's (it does not jump to B's system clock), so the clamp has nothing to cut.
		expect(parseHlc(edits[0]).wall).toBe(T);
	});

	it("a clock 1 hour ahead would beat an honest later edit; the server's clamp cuts that stamp back to server time plus 60 s", () => {
		const skewed = clockAt(NODE_A, T + 3_600_000).clock.tick();
		const honestLater = clockAt(NODE_B, T + 120_000).clock.tick();
		expect(isNewer(honestLater, skewed)).toBe(false);
		expect(isNewer(honestLater, clampHlc(skewed, T))).toBe(true);
	});
});

// ------------------------------------------------------------------------------------------------------------------
// M4 step 10 (#96): the pure helpers the client's data layer uses. The clock's state lives in IndexedDB (meta.clock),
// so a stamp is made from the last stamp read in the same transaction: nextHlc is a tick, mergeHlc a receive.
//   nextHlc(last: Hlc | null, node: string, nowMs: number): Hlc
//   mergeHlc(last: Hlc | null, remote: Hlc, node: string, nowMs: number): Hlc   (returns the new last stamp)
// createClock is rebuilt on them and behaves as before (the createClock tests above are unchanged).

describe("nextHlc", () => {
	const at = (wall: number, counter = 0, node = NODE_A) => formatHlc({ wall, counter, node });

	it("with no last stamp: the wall is now and the counter 0", () => {
		expect(nextHlc(null, NODE_A, T)).toBe(at(T, 0));
	});

	it("now is ahead of the last stamp: takes now and resets the counter", () => {
		expect(nextHlc(at(T, 7), NODE_A, T + 1)).toBe(at(T + 1, 0));
	});

	it("within the same millisecond: counts on", () => {
		expect(nextHlc(at(T, 0), NODE_A, T)).toBe(at(T, 1));
		expect(nextHlc(at(T, 41), NODE_A, T)).toBe(at(T, 42));
	});

	it("the system clock stepped back: keeps the last wall and counts on", () => {
		expect(nextHlc(at(T, 3), NODE_A, T - 5000)).toBe(at(T, 4));
	});

	it("uses the node it is given, not the last stamp's node", () => {
		const next = nextHlc(at(T, 3, NODE_B), NODE_A, T);
		expect(parseHlc(next).node).toBe(NODE_A);
		expect(next).toBe(at(T, 4, NODE_A));
	});

	it("returns a valid stamp, newer than the last one", () => {
		const last = at(T, 9, NODE_A);
		const next = nextHlc(last, NODE_A, T);
		expect(Hlc.safeParse(next).success).toBe(true);
		expect(isNewer(next, last)).toBe(true);
	});

	it("throws when the counter would pass 99999", () => {
		expect(() => nextHlc(at(T, 99_999), NODE_A, T)).toThrow();
		expect(() => nextHlc(at(T, 99_999), NODE_A, T - 1)).toThrow();
		expect(nextHlc(at(T, 99_999), NODE_A, T + 1)).toBe(at(T + 1, 0)); // a later wall resets it
	});

	it("throws on a node that is not 16 lowercase hex digits and on a wall out of range (too large)", () => {
		expect(() => nextHlc(null, "nope", T)).toThrow();
		expect(() => nextHlc(null, NODE_A, MAX_WALL + 1)).toThrow();
	});

	it("throws on a last stamp that is not a stamp", () => {
		expect(() => nextHlc("not a stamp", NODE_A, T)).toThrow();
	});

	it("is pure: the same arguments give the same stamp", () => {
		const last = at(T, 2);
		expect(nextHlc(last, NODE_A, T)).toBe(nextHlc(last, NODE_A, T));
	});

	it("feeding each result back in gives strictly increasing stamps, whatever the system clock does", () => {
		let last: Hlc | null = null;
		let seed = 777;
		for (let i = 0; i < 1000; i++) {
			seed = (seed * 1103515245 + 12345) % 2 ** 31;
			const next = nextHlc(last, NODE_A, T + ((seed >> 8) % 41) - 20);
			if (last) expect(next > last).toBe(true);
			last = next;
		}
	});
});

describe("mergeHlc", () => {
	const at = (wall: number, counter = 0, node = NODE_A) => formatHlc({ wall, counter, node });
	const remoteAt = (wall: number, counter = 0) => formatHlc({ wall, counter, node: NODE_B });

	it("remote ahead of the last stamp and of now: the remote wall, the remote counter plus one", () => {
		expect(mergeHlc(at(T, 0), remoteAt(T + 5000, 3), NODE_A, T)).toBe(at(T + 5000, 4));
	});

	it("remote behind the last stamp and now: the counter goes on from the last stamp", () => {
		expect(mergeHlc(at(T, 2), remoteAt(T - 3000, 9), NODE_A, T - 100)).toBe(at(T, 3));
	});

	it("last wall equals the remote wall: the larger counter plus one", () => {
		expect(mergeHlc(at(T, 1), remoteAt(T, 7), NODE_A, T)).toBe(at(T, 8));
		expect(mergeHlc(at(T, 1), remoteAt(T, 0), NODE_A, T)).toBe(at(T, 2));
	});

	it("now ahead of the last stamp and the remote: the wall moves to now and the counter resets", () => {
		expect(mergeHlc(at(T, 1), remoteAt(T + 2000, 4), NODE_A, T + 10_000)).toBe(at(T + 10_000, 0));
	});

	it("the remote wall equals now and is ahead of the last stamp: the remote counter plus one", () => {
		expect(mergeHlc(at(T - 1, 8), remoteAt(T, 4), NODE_A, T)).toBe(at(T, 5));
	});

	it("last wall equals now and the remote is behind: the last counter plus one", () => {
		expect(mergeHlc(at(T, 5), remoteAt(T - 10, 99), NODE_A, T)).toBe(at(T, 6));
	});

	it("works with no last stamp", () => {
		expect(mergeHlc(null, remoteAt(T + 1000, 0), NODE_A, T)).toBe(at(T + 1000, 1));
		expect(mergeHlc(null, remoteAt(T, 4), NODE_A, T)).toBe(at(T, 5));
		expect(mergeHlc(null, remoteAt(T - 1000, 4), NODE_A, T)).toBe(at(T, 0));
	});

	it("uses the node it is given and returns a valid stamp", () => {
		const merged = mergeHlc(null, remoteAt(T, 0), NODE_A, T);
		expect(Hlc.safeParse(merged).success).toBe(true);
		expect(parseHlc(merged).node).toBe(NODE_A);
	});

	it("the result is newer than the last stamp and than the remote one, whatever the inputs", () => {
		let last: Hlc | null = null;
		const remotes = [
			remoteAt(T + 90_000, 99),
			remoteAt(T - 90_000, 99),
			remoteAt(T, 0),
			remoteAt(T + 90_000, 100),
		];
		for (const remote of remotes) {
			const merged = mergeHlc(last, remote, NODE_A, T + 5);
			expect(isNewer(merged, remote)).toBe(true);
			if (last) expect(isNewer(merged, last)).toBe(true);
			last = merged;
		}
	});

	it("the next tick after a merge is newer than the remote stamp (the data layer's guarantee)", () => {
		const remote = remoteAt(T + 30_000, 12);
		const merged = mergeHlc(at(T, 0), remote, NODE_A, T);
		expect(isNewer(nextHlc(merged, NODE_A, T), remote)).toBe(true);
	});

	it("throws when the counter would pass 99999", () => {
		expect(() => mergeHlc(null, remoteAt(T, 99_999), NODE_A, T)).toThrow();
		expect(() => mergeHlc(at(T, 99_999), remoteAt(T - 1, 0), NODE_A, T)).toThrow();
	});

	it("throws on a remote or last stamp that is not a stamp", () => {
		expect(() => mergeHlc(null, "not a stamp", NODE_A, T)).toThrow();
		expect(() => mergeHlc("not a stamp", remoteAt(T), NODE_A, T)).toThrow();
	});
});

describe("createClock on top of nextHlc and mergeHlc", () => {
	it("issues the same stamps as the pure helpers do, for any mix of ticks, receives and system clock moves", () => {
		const { clock, set } = clockAt(NODE_A, T);
		let last: Hlc | null = null;
		let seed = 4242;
		for (let i = 0; i < 500; i++) {
			seed = (seed * 1103515245 + 12345) % 2 ** 31;
			const now = T + ((seed >> 8) % 61) - 30;
			set(now);
			if ((seed >> 4) % 3 === 0) {
				const remote = formatHlc({
					wall: T + ((seed >> 12) % 81) - 40,
					counter: (seed >> 6) % 20,
					node: NODE_B,
				});
				clock.receive(remote);
				last = mergeHlc(last, remote, NODE_A, now);
			} else {
				last = nextHlc(last, NODE_A, now);
				expect(clock.tick()).toBe(last);
			}
			expect(clock.last()).toBe(last);
		}
	});
});
