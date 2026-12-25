// The owner's emergency switches (#479, ADR 0041): publishing and sign-ups can be turned off in the database, without a
// release (docs/RUNBOOK.md). They are the document `current` of the collection `switches`. Read with the driver's own
// method: the owner edits it by hand, so anything can be in it.
//
// They are for on and off only. The numbers of the limits are in limits.ts.
import mongoose from "mongoose";
import type { Logger } from "pino";

import { HttpError } from "./middleware/errors.ts";

/** How long an answer is remembered, so a change takes at most this long to work. */
export const SWITCHES_CACHE_MS = 30_000;
/** A dead connection can take far longer to fail than a request may take, so a look at the switches gives up before. */
export const SWITCHES_TIMEOUT_MS = 2500;

const PAUSED = {
	publishing: "Publishing is paused at the moment. Please try again later.",
	signUp: "Signing up is paused at the moment. Please try again later.",
};
export type Switch = keyof typeof PAUSED;
type Switches = Record<Switch, boolean>;

const ID = "current";
const ALL_ON: Switches = { publishing: true, signUp: true };

/** Only `true` is on, so that a mistake in a value turns the feature off. A field that isn't there is on. */
const isOn = (value: unknown) => value === undefined || value === true;

interface Found {
	switches: Switches;
	/** The names of fields that do nothing, such as a misspelt one. */
	unknown: string;
}
let last: (Found & { until: number }) | undefined;
let reading: Promise<Switches> | undefined;

/** For tests, which empty the database. */
export const forgetSwitches = () => {
	last = undefined;
	reading = undefined;
};

async function find(logger: Logger): Promise<Found> {
	if (mongoose.connection.readyState !== mongoose.ConnectionStates.connected)
		throw new HttpError(503, "unavailable", "Database unavailable");
	const collection = mongoose.connection.collection<{ _id: string } & Record<string, unknown>>(
		"switches"
	);
	const found = await collection.findOne({ _id: ID });
	// So that the owner finds something to edit. The app works without it, for example while its user can only read
	if (!found)
		await collection
			.updateOne({ _id: ID }, { $setOnInsert: ALL_ON }, { upsert: true })
			.catch((err: unknown) => logger.warn({ err }, "The switches couldn't be created"));
	const { _id, publishing, signUp, ...others } = found ?? { _id: ID };
	return {
		switches: { publishing: isOn(publishing), signUp: isOn(signUp) },
		unknown: Object.keys(others).sort().join(", "),
	};
}

/** Rejects when there is no answer in time. An answer that comes later is ignored: it can be older than the next one. */
async function read(logger: Logger): Promise<Switches> {
	let timer: NodeJS.Timeout | undefined;
	const tooLate = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new HttpError(503, "unavailable", "Database unavailable")),
			SWITCHES_TIMEOUT_MS
		);
	});
	const { switches, unknown } = await Promise.race([find(logger), tooLate]).finally(() =>
		clearTimeout(timer)
	);
	// Once for each change, not at each look
	if (unknown && unknown !== last?.unknown)
		logger.warn({ unknown }, "The switches have fields that do nothing");
	const before = last?.switches ?? ALL_ON;
	if (before.publishing !== switches.publishing || before.signUp !== switches.signUp)
		logger.warn({ switches }, "The switches have changed");
	last = { switches, until: performance.now() + SWITCHES_CACHE_MS, unknown };
	return switches;
}

/** The switches as they were at most SWITCHES_CACHE_MS ago, or the last known ones when they can't be read. */
export async function readSwitches(logger: Logger): Promise<Switches> {
	if (last && performance.now() < last.until) return last.switches;
	const current = (reading ??= read(logger));
	try {
		return await current;
	} catch (err) {
		if (!last) throw err;
		logger.warn({ err }, "The switches couldn't be read, so the last known ones stay");
		return last.switches;
	} finally {
		if (reading === current) reading = undefined;
	}
}

/** Throws 503 when the owner has turned this off. It raises no alert. */
export async function requireOn(name: Switch, logger: Logger): Promise<void> {
	if ((await readSwitches(logger))[name]) return;
	const error = new HttpError(503, "unavailable", PAUSED[name]);
	error.isExpected = true;
	throw error;
}
