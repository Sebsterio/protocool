import mongoose from "mongoose";

// A published copy of a protocol, in the public library (step 9). `authorId` is never sent to clients.
const schema = new mongoose.Schema(
	{
		id: { type: String, required: true },
		authorId: { type: mongoose.Schema.Types.ObjectId, required: true },
		author: { type: String, required: true },
		name: { type: String, required: true },
		// `required` would refuse "", which the contract allows.
		description: { type: String, default: "" },
		targets: { type: mongoose.Schema.Types.Mixed, required: true },
		// The copies it was imported from (P-14), as sent. [] is valid, so no `required` here either.
		sources: { type: mongoose.Schema.Types.Mixed, default: [] },
		// The publisher's choice (P-32).
		allowRepublish: { type: Boolean, required: true },
		publishedAt: { type: Date, required: true },
	},
	{ strict: "throw", versionKey: false }
);
schema.index({ id: 1 }, { unique: true });
schema.index({ publishedAt: -1, id: -1 }); // the list's order
schema.index({ authorId: 1 });

export default mongoose.model("PublicProtocol", schema, "publicProtocols");
