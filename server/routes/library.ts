import {
	type PublicProtocol as PublicProtocolBody,
	endpoints,
	isFullLibraryPage,
	isReadableName,
	isTooLargeToPublish,
	publishedPart,
} from "@app/shared";
import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { randomUUID } from "node:crypto";
import type { Logger } from "pino";

import { type AccountLimits, LIBRARY_CACHE_MS } from "../limits.ts";
import { HttpError } from "../middleware/errors.ts";
import PublicProtocol from "../models/public-protocol.ts";
import { lockOwner } from "../owner.ts";
import type { Handler, Route } from "../route.ts";
import { requireOn } from "../switches.ts";

const READ_AT_ONCE = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Throws when the account has published as much as it may (#134). After `lockOwner`, so two requests can't both fit. */
async function checkPublishLimits(
	authorId: mongoose.Types.ObjectId,
	{ maxPublished, maxPublishedPerDay }: AccountLimits,
	session: ClientSession
): Promise<void> {
	const total = await PublicProtocol.countDocuments({ authorId }, { session });
	if (total >= maxPublished)
		throw new HttpError(
			403,
			"forbidden",
			`You have published ${maxPublished} protocols, which is the most an account can publish.`
		);
	const today = await PublicProtocol.countDocuments(
		{ authorId, publishedAt: { $gt: new Date(Date.now() - DAY_MS) } },
		{ session }
	);
	if (today >= maxPublishedPerDay)
		throw new HttpError(
			429,
			"too_many_requests",
			`You can publish ${maxPublishedPerDay} protocols in 24 hours. Please try again later.`
		);
}

/** Newest first, after `last` if there is one, up to `limit` protocols or the size of a page. */
async function readPage(
	limit: number,
	last?: { before: Date; beforeId: string | undefined }
): Promise<PublicProtocolBody[]> {
	// Two protocols can be published in the same millisecond, so the id decides between those
	const rest = last
		? {
				$or: [
					{ publishedAt: { $lt: last.before } },
					{ publishedAt: last.before, id: { $lt: last.beforeId } },
				],
			}
		: {};
	// A few at a time: they can be large, and the rest of a full page isn't needed
	const docs = PublicProtocol.find(rest, { _id: 0, authorId: 0 })
		.sort({ publishedAt: -1, id: -1 })
		.limit(limit)
		.lean()
		.cursor({ batchSize: READ_AT_ONCE });
	const page: PublicProtocolBody[] = [];
	try {
		for await (const doc of docs) {
			const { id, name, description, targets, sources, author, publishedAt, allowRepublish } = doc;
			page.push({
				id,
				name,
				description,
				targets,
				sources,
				author,
				publishedAt: publishedAt.toISOString(),
				allowRepublish,
			});
			if (isFullLibraryPage(page)) break;
		}
	} finally {
		await docs.close(); // `break` doesn't, and the database would keep it open for 10 minutes
	}
	return page;
}

/** The first page, by its limit: everyone who opens the library asks for it. */
const firstPages = new Map<number, { page: Promise<PublicProtocolBody[]>; until: number }>();

/** After a publication, and after an account's deletion, which takes its copies with it. */
export const forgetFirstPages = () => firstPages.clear();

export function register(route: Route, logger: Logger): void {
	route(endpoints.listLibrary, ({ query: { limit, before, beforeId } }) => {
		if (before !== undefined) return readPage(limit, { before: new Date(before), beforeId });
		const kept = firstPages.get(limit);
		if (kept && performance.now() < kept.until) return kept.page;
		const page = readPage(limit);
		const read = { page, until: performance.now() + LIBRARY_CACHE_MS };
		firstPages.set(limit, read);
		page.catch(() => firstPages.get(limit) === read && firstPages.delete(limit));
		return page;
	});

	const publish: Handler<typeof endpoints.publishToLibrary> = async ({ user, body }) => {
		const id = randomUUID();
		const { protocol, allowRepublish } = body;
		if (!isReadableName(protocol.name))
			throw new HttpError(
				400,
				"bad_request",
				"The protocol's name must have visible characters, and none that turn the text around"
			);
		// Here and not in the contract, whose refusals have no message of their own: an app from before the limit shows it
		if (isTooLargeToPublish(protocol))
			throw new HttpError(
				400,
				"bad_request",
				"This protocol is too large to publish. Shorten its descriptions, or hide or delete some targets."
			);
		const authorId = new mongoose.Types.ObjectId(user.id);
		await mongoose.connection.transaction(async (session) => {
			const limits = await lockOwner(authorId, session);
			await checkPublishLimits(authorId, limits, session);
			await PublicProtocol.create(
				[
					{
						id,
						authorId,
						author: user.name,
						...publishedPart(protocol),
						allowRepublish,
						publishedAt: new Date(),
					},
				],
				{ session }
			);
		});
		forgetFirstPages();
		return { id };
	};
	route(endpoints.publishToLibrary, publish, () => requireOn("publishing", logger));
}
