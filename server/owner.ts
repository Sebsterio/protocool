// The account's lifecycle guard (ADR 0024, #223). A request checks its session before it writes, and the account can be
// deleted in between. So the account's `user` document decides which of the two comes first: every transaction that
// writes something an account owns updates that document (lockOwner), and the deletion removes it, together with
// everything else, in one transaction (deleteAccount). MongoDB lets only one of two transactions that write the same
// document commit; the other starts again and sees the result. So a write either commits before the deletion, which
// then deletes it, or finds no account and is refused. Nothing an account owns can be written after its deletion.
import mongoose from "mongoose";
import type { ClientSession } from "mongoose";

import { type AccountLimits, limitsOf } from "./limits.ts";
import { HttpError } from "./middleware/errors.ts";
import ArchivedTargetRecord from "./models/archived-target-record.ts";
import EntryRecord from "./models/entry-record.ts";
import ProtocolRecord from "./models/protocol-record.ts";
import PublicProtocol from "./models/public-protocol.ts";
import PublishCounter from "./models/publish-counter.ts";
import SettingsRecord from "./models/settings-record.ts";
import SyncCounter from "./models/sync-counter.ts";

/** Better Auth's collections that belong to a user. It keys sessions and credentials by `userId`, an ObjectId. */
const USERS = "user";
const OWNED_BY_USER = ["session", "account"];
/** Its collection of links to set a new password. Their `value` is the user's id, as text. */
const RESET_LINKS = "verification";

/** Makes every link to set a new password for this account useless. */
export async function forgetResetLinks(userId: string, session?: ClientSession): Promise<void> {
	await mongoose.connection.collection(RESET_LINKS).deleteMany({ value: userId }, { session });
}

/**
 * Writes to the account's `user` document, so that this conflicts with a deletion under way. Resolves false when the
 * account is gone. The write must change the document each time: MongoDB skips one that doesn't, and then there is no
 * conflict. Better Auth ignores the field.
 */
export async function touchOwner(
	userId: mongoose.Types.ObjectId,
	session?: ClientSession
): Promise<boolean> {
	const { matchedCount } = await mongoose.connection
		.collection(USERS)
		.updateOne({ _id: userId }, { $inc: { ownerWrites: 1 } }, { session });
	return matchedCount > 0;
}

/**
 * The first step of every transaction that writes something the account owns: the same write as `touchOwner`. Returns what
 * the account may use, by its tier. Throws 401 when the account is gone.
 */
export async function lockOwner(
	userId: mongoose.Types.ObjectId,
	session: ClientSession
): Promise<AccountLimits> {
	const user = await mongoose.connection
		.collection(USERS)
		.findOneAndUpdate(
			{ _id: userId },
			{ $inc: { ownerWrites: 1 } },
			{ session, projection: { tier: 1 } }
		);
	if (!user) throw new HttpError(401, "unauthorized", "Not signed in");
	return limitsOf(user.tier);
}

/** What the account may use, for showing it. A write takes its limits from `lockOwner`. */
export async function accountLimits(userId: mongoose.Types.ObjectId): Promise<AccountLimits> {
	const user = await mongoose.connection
		.collection(USERS)
		.findOne({ _id: userId }, { projection: { tier: 1 } });
	return limitsOf(user?.tier);
}

/**
 * Deletes the account and everything it owns, in one transaction (#39): all of it is gone, or none of it, so there is
 * never a half-deleted account to resume. When this throws, everything is still there and deleting again starts over. A
 * request can still fail after this has succeeded (Better Auth has steps of its own, and an answer can get lost).
 */
export async function deleteAccount(userId: string): Promise<void> {
	const id = new mongoose.Types.ObjectId(userId);
	await mongoose.connection.transaction(async (session) => {
		// The guard first, so that a concurrent write conflicts here and not after the other deletions
		await mongoose.connection.collection(USERS).deleteOne({ _id: id }, { session });
		for (const name of OWNED_BY_USER)
			await mongoose.connection.collection(name).deleteMany({ userId: id }, { session });
		await forgetResetLinks(userId, session);
		for (const Model of [ProtocolRecord, EntryRecord, SettingsRecord, ArchivedTargetRecord])
			await Model.deleteMany({ userId: id }, { session });
		await SyncCounter.deleteMany({ userId: id }, { session });
		await PublishCounter.deleteMany({ userId: id }, { session });
		// Published copies are deleted with their author's account (#122)
		await PublicProtocol.deleteMany({ authorId: id }, { session });
	});
}
