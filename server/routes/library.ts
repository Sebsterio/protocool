import { type PublicProtocol as PublicProtocolBody, endpoints } from "@app/shared";
import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { randomUUID } from "node:crypto";

import { MAX_PUBLISHED, MAX_PUBLISHED_PER_DAY } from "../limits.ts";
import { HttpError } from "../middleware/errors.ts";
import PublicProtocol from "../models/public-protocol.ts";
import { lockOwner } from "../owner.ts";
import type { Route } from "../route.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Throws when the account has published as much as it may (#134). After `lockOwner`, so two requests can't both fit. */
async function checkPublishLimits(
	authorId: mongoose.Types.ObjectId,
	session: ClientSession
): Promise<void> {
	const total = await PublicProtocol.countDocuments({ authorId }, { session });
	if (total >= MAX_PUBLISHED)
		throw new HttpError(
			403,
			"forbidden",
			`You have published ${MAX_PUBLISHED} protocols, which is the most an account can publish.`
		);
	const today = await PublicProtocol.countDocuments(
		{ authorId, publishedAt: { $gt: new Date(Date.now() - DAY_MS) } },
		{ session }
	);
	if (today >= MAX_PUBLISHED_PER_DAY)
		throw new HttpError(
			429,
			"too_many_requests",
			`You can publish ${MAX_PUBLISHED_PER_DAY} protocols in 24 hours. Please try again later.`
		);
}

export function register(route: Route): void {
	route(endpoints.listLibrary, async ({ query: { limit, before, beforeId } }) => {
		const last = before === undefined ? undefined : new Date(before);
		// Two protocols can be published in the same millisecond, so the id decides between those
		const rest = last
			? { $or: [{ publishedAt: { $lt: last } }, { publishedAt: last, id: { $lt: beforeId } }] }
			: {};
		const docs = await PublicProtocol.find(rest, { _id: 0, authorId: 0 })
			.sort({ publishedAt: -1, id: -1 })
			.limit(limit)
			.lean();
		return docs.map(
			({
				id,
				name,
				description,
				targets,
				sources,
				author,
				publishedAt,
				allowRepublish,
			}): PublicProtocolBody => ({
				id,
				name,
				description,
				targets: targets,
				sources: sources,
				author,
				publishedAt: publishedAt.toISOString(),
				allowRepublish,
			})
		);
	});

	route(endpoints.publishToLibrary, async ({ user, body }) => {
		const id = randomUUID();
		const { protocol, allowRepublish } = body;
		// Hidden targets aren't published (P-31), and the copy has no `hidden` key.
		const targets = protocol.targets
			.filter((target) => !target.hidden)
			.map(({ hidden: _hidden, ...target }) => target);
		const authorId = new mongoose.Types.ObjectId(user.id);
		await mongoose.connection.transaction(async (session) => {
			await lockOwner(authorId, session);
			await checkPublishLimits(authorId, session);
			await PublicProtocol.create(
				[
					{
						id,
						authorId,
						author: user.name,
						name: protocol.name,
						description: protocol.description,
						targets,
						sources: protocol.sources,
						allowRepublish,
						publishedAt: new Date(),
					},
				],
				{ session }
			);
		});
		return { id };
	});
}
