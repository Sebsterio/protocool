import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

import ArchivedTargetRecord from "./archived-target-record.ts";
import EntryRecord from "./entry-record.ts";
import ProtocolRecord from "./protocol-record.ts";
import SettingsRecord from "./settings-record.ts";

// One document for the whole database: the name of its data since the last restore (ADR 0020, #338). Whoever restores a
// backup deletes it (scripts/restore-test.sh), and the next sync makes a new one, which tells every device.
const schema = new mongoose.Schema(
	{
		_id: { type: String, required: true },
		value: { type: String, required: true },
	},
	{ strict: "throw", versionKey: false }
);

const SyncEpoch = mongoose.model("SyncEpoch", schema, "syncEpochs");
export default SyncEpoch;

const ID = "current";

const readEpoch = async () => (await SyncEpoch.findById(ID).lean())?.value;

async function makeEpoch(): Promise<string> {
	// Made since the caller looked: then the memory below is no longer the restored one
	const existing = await readEpoch();
	if (existing) return existing;
	// The restored memory of clamped stamps (sync/replay.ts) is older than what the devices send again, and would take a
	// newer version for a retry (#338). Before the epoch exists: a device sends again only once it has the epoch. The records'
	// `size` still counts the memory until their next change.
	for (const Record of [ArchivedTargetRecord, EntryRecord, ProtocolRecord, SettingsRecord])
		await Record.updateMany({ clamped: { $exists: true } }, { $unset: { clamped: 1 } });
	// Two requests at once make one: $setOnInsert keeps the first, and the loser of the insert reads it
	const made = await SyncEpoch.findOneAndUpdate(
		{ _id: ID },
		{ $setOnInsert: { value: randomUUID() } },
		{ upsert: true, returnDocument: "after", lean: true }
	).catch(async (error: unknown) => {
		if (!(error instanceof mongoose.mongo.MongoServerError) || error.code !== 11000) throw error;
		return SyncEpoch.findById(ID).lean();
	});
	if (!made) throw new Error("sync epoch upsert returned nothing");
	return made.value;
}

let making: Promise<string> | undefined;

/** Read at every sync: a restore doesn't restart the server. Requests that find none share the making of one. */
export const currentEpoch = async (): Promise<string> =>
	(await readEpoch()) ??
	(making ??= makeEpoch().finally(() => {
		making = undefined;
	}));
