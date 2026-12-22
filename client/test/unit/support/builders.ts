// Small builders for the data-layer and sync tests: valid ProtocolData and EntryData in the shapes of ADR 0032 (they must
// pass the shared Zod schemas, which the fake server checks), fixed ids and stamps.
import { formatHlc, parseHlc } from "@app/shared";
import type { EntryData, EntryLevel, Hlc, Line, ProtocolData } from "@app/shared";

export type TargetData = ProtocolData["targets"][number];

// Fixed ids that pass the contract's Uuid check (RFC 4122 v4 shape).
export const ID_A = "11111111-1111-4111-8111-111111111111";
export const ID_B = "22222222-2222-4222-8222-222222222222";
export const ID_C = "33333333-3333-4333-8333-333333333333";
export const TARGET_X = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const TARGET_Y = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export const REMOTE_NODE = "fedcba9876543210";

export function target(id: string, name = "Arms", overrides: Partial<TargetData> = {}): TargetData {
	return {
		id,
		name,
		icon: "arms",
		levels: [
			{ id: "l-light", label: "Light", intensity: 1, recovery: 0 },
			{ id: "l-hard", label: "Hard", intensity: 3, recovery: 2 },
		],
		metrics: [
			{ id: "p-sets", label: "sets", type: "number", default: 3 },
			{ id: "p-warm", label: "warm-up", type: "checkbox", default: false },
		],
		...overrides,
	};
}

export function protocolData(
	name = "My protocol",
	targets: TargetData[] = [target(TARGET_X)]
): ProtocolData {
	return { name, description: "A protocol", targets, sources: [] };
}

/** A level snapshot (M-21): a custom level unless `levelId` is given. Done by default. */
export function entryLevel(intensity = 2, recovery = 1, done = true, levelId?: string): EntryLevel {
	return { ...(levelId ? { levelId } : {}), intensity, recovery, done };
}

/** One line (a log by default) with a value for each of `target()`'s metrics. */
export function line(done = true, values: Line["values"] = { "p-sets": 3, "p-warm": true }): Line {
	return { values, done };
}

/** A valid entry: one log and a done level (intensity 2, recovery 1). */
export function entryData(
	date: string,
	targetId: string,
	overrides: Partial<EntryData> = {}
): EntryData {
	return { date, targetId, details: [line()], level: entryLevel(), ...overrides };
}

/** A stamp from another device, `msFromNow` after the current time. */
export function remoteStamp(msFromNow = 0, counter = 0, now = Date.now()): Hlc {
	return formatHlc({ wall: now + msFromNow, counter, node: REMOTE_NODE });
}

/** A stamp from another device whose wall time is `deltaMs` after (or before, if negative) `hlc`'s. */
export function shiftStamp(hlc: Hlc, deltaMs: number): Hlc {
	const { wall } = parseHlc(hlc);
	return formatHlc({ wall: wall + deltaMs, counter: 0, node: REMOTE_NODE });
}

/** The days "2026-01-01", "2026-01-02", … (UTC arithmetic on plain dates, so no time zone or DST effects). */
export function days(count: number): string[] {
	return Array.from({ length: count }, (_, i) =>
		new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)
	);
}
