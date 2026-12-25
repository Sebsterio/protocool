import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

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

/** Read at every sync: a restore doesn't restart the server. */
export async function currentEpoch(): Promise<string> {
	const found = await SyncEpoch.findById(ID).lean();
	if (found) return found.value;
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
