import mongoose from "mongoose";

import { recordFields } from "./record-fields.ts";

// One sync record per { userId, id } (ADR 0020, 0021): the whole record, last write wins by `hlc`. A tombstone has no
// `data`. `rev` is the user's revision counter value at the write (sync-counter.ts).
const schema = new mongoose.Schema(recordFields, { strict: "throw", versionKey: false });
schema.index({ userId: 1, id: 1 }, { unique: true });
schema.index({ userId: 1, rev: 1 });

export default mongoose.model("ArchivedTargetRecord", schema, "archivedTargets");
