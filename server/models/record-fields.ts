import mongoose from "mongoose";

/** The fields every sync record has (protocols, entries, settings, archived targets). */
export const recordFields = {
	userId: { type: mongoose.Schema.Types.ObjectId, required: true },
	id: { type: String, required: true },
	hlc: { type: String, required: true },
	rev: { type: Number, required: true },
	deleted: { type: Boolean, required: true },
	data: { type: mongoose.Schema.Types.Mixed },
	/** What the record counts for in the user's storage limit (sync-counter.ts), in bytes. */
	size: { type: Number },
	/** Per device (node), the highest clamped stamp this record was sent, so that retries are ignored (sync/replay.ts). */
	clamped: { type: mongoose.Schema.Types.Mixed },
};
