// What a record remembers to recognise a retried change whose stamp was clamped (ADR 0020, #223).
//
// A clamped stamp is clamped again on a retry, to a later time, and could then win over a newer edit. So a record
// remembers, per device (the stamp's node), the highest clamped stamp it was sent, accepted or not. A device's stamps
// only increase, so a change from that device at or below it is a retry, or older than the device's own later edit:
// either way it's ignored.
//
// Two rules keep that memory small:
// - A stamp that isn't newer than the record's own is forgotten. Clamping never raises a stamp and the record's never
//   goes back, so a retry of it loses on its own.
// - At most MAX_DEVICES are remembered. Beyond that, the lowest stamp of another device goes. That device's retry
//   could win again, but only when this many devices with fast clocks have written one record, all of them still ahead
//   of it. (Logging out gives a device a new node.)
import type { Hlc } from "@app/shared";

/** The highest clamped stamp per device. */
export type Clamped = Readonly<Record<string, Hlc>>;

export const MAX_DEVICES = 32;

const nodeOf = (hlc: Hlc) => hlc.slice(-16);

/** Whether this change is a retry, or older than what its device sent later. */
export function isReplay(clamped: Clamped, hlc: Hlc): boolean {
	const highest = clamped[nodeOf(hlc)];
	return highest !== undefined && hlc <= highest;
}

/** The memory after `hlc` was sent and clamped. */
export function rememberClamped(clamped: Clamped, hlc: Hlc): Clamped {
	const node = nodeOf(hlc);
	const others = Object.entries(clamped)
		.filter(([other]) => other !== node)
		.sort(([, a], [, b]) => (a < b ? 1 : -1))
		.slice(0, MAX_DEVICES - 1);
	return Object.fromEntries([...others, [node, hlc]]);
}

/** The memory without what a record with this stamp doesn't need. */
export const forgetPassed = (clamped: Clamped, recordHlc: Hlc): Clamped =>
	Object.fromEntries(Object.entries(clamped).filter(([, hlc]) => hlc > recordHlc));
