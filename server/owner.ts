// The account's lifecycle guard (ADR 0024, #223). A request checks its session before it writes, and the account can be
// deleted in between. So the account's `user` document decides which of the two comes first: every transaction that
// writes something an account owns updates that document (lockOwner), and the deletion removes it, together with
// everything else, in one transaction (deleteAccount). MongoDB lets only one of two transactions that write the same
// document commit; the other starts again and sees the result. So a write either commits before the deletion, which
// then deletes it, or finds no account and is refused. Nothing an account owns can be written after its deletion.
import mongoose from "mongoose";
import type { ClientSession } from "mongoose";

import { HttpError } from "./middleware/errors.ts";
import EntryRecord from "./models/entry-record.ts";
import ProtocolRecord from "./models/protocol-record.ts";
import PublicProtocol from "./models/public-protocol.ts";
import SettingsRecord from "./models/settings-record.ts";
import SyncCounter from "./models/sync-counter.ts";

/** Better Auth's collections that belong to a user. It keys sessions and credentials by `userId`, an ObjectId. */
const USERS = "user";
const OWNED_BY_USER = ["session", "account"];

/**
 * The first step of every transaction that writes something the account owns. Throws 401 when the account is gone. The
 * update must change the document each time: MongoDB skips one that doesn't, and then there is no conflict. Better Auth
 * ignores the field.
 */
export async function lockOwner(
	userId: mongoose.Types.ObjectId,
	session: ClientSession
): Promise<void> {
	const { matchedCount } = await mongoose.connection
		.collection(USERS)
		.updateOne({ _id: userId }, { $inc: { ownerWrites: 1 } }, { session });
	if (matchedCount === 0) throw new HttpError(401, "unauthorized", "Not signed in");
}

/** Whether the account still exists. */
export const accountExists = async (userId: string): Promise<boolean> =>
	(await mongoose.connection
		.collection(USERS)
		.countDocuments({ _id: new mongoose.Types.ObjectId(userId) })) > 0;

/**
 * Deletes the account and everything it owns, in one transaction (#39): all of it is gone, or none of it. There is no
 * half-deleted account to resume; after a failure, deleting again starts from the beginning.
 */
export async function deleteAccount(userId: string): Promise<void> {
	const id = new mongoose.Types.ObjectId(userId);
	await mongoose.connection.transaction(async (session) => {
		// The guard first, so that a concurrent write conflicts here and not after the other deletions
		await mongoose.connection.collection(USERS).deleteOne({ _id: id }, { session });
		for (const name of OWNED_BY_USER)
			await mongoose.connection.collection(name).deleteMany({ userId: id }, { session });
		for (const Model of [ProtocolRecord, EntryRecord, SettingsRecord, SyncCounter])
			await Model.deleteMany({ userId: id }, { session });
		// Published copies are deleted with their author's account (#122)
		await PublicProtocol.deleteMany({ authorId: id }, { session });
	});
}
