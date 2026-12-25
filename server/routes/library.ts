import {
	type ProtocolSummary,
	type PublicProtocol as PublicProtocolBody,
	type QueryOf,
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

interface Last {
	before: Date;
	beforeId: string | undefined;
}

/** What comes after `last` in the list. Two protocols can be published in the same millisecond, so the id decides then. */
const after = (last?: Last) =>
	last
		? {
				$or: [
					{ publishedAt: { $lt: last.before } },
					{ publishedAt: last.before, id: { $lt: last.beforeId } },
				],
			}
		: {};
const NEWEST_FIRST = { publishedAt: -1, id: -1 } as const;

/** Only what the list shows is read, because the database's transfer is limited (B2-01). */
async function readSummaries(limit: number, last?: Last): Promise<ProtocolSummary[]> {
	const shown = {
		_id: 0,
		id: 1,
		name: 1,
		author: 1,
		publishedAt: 1,
		"targets.name": 1,
		"targets.icon": 1,
	};
	const docs = await PublicProtocol.find(after(last), shown).sort(NEWEST_FIRST).limit(limit).lean();
	return docs.map(({ id, name, author, publishedAt, targets }) => ({
		id,
		name,
		author,
		publishedAt: publishedAt.toISOString(),
		targets,
	}));
}

type Doc = Omit<PublicProtocolBody, "publishedAt"> & { publishedAt: Date };
const WITHOUT_AUTHOR_ID = { _id: 0, authorId: 0 } as const;

const toBody = (doc: Doc): PublicProtocolBody => {
	const { id, name, description, targets, sources, author, publishedAt, allowRepublish } = doc;
	return {
		id,
		name,
		description,
		targets,
		sources,
		author,
		publishedAt: publishedAt.toISOString(),
		allowRepublish,
	};
};

/** Whole protocols, up to `limit` or the size of a page. */
async function readPage(limit: number, last?: Last): Promise<PublicProtocolBody[]> {
	// A few at a time: they can be large, and the rest of a full page isn't needed
	const docs = PublicProtocol.find(after(last), WITHOUT_AUTHOR_ID)
		.sort(NEWEST_FIRST)
		.limit(limit)
		.lean()
		.cursor({ batchSize: READ_AT_ONCE });
	const page: PublicProtocolBody[] = [];
	try {
		for await (const doc of docs) {
			page.push(toBody(doc));
			if (isFullLibraryPage(page)) break;
		}
	} finally {
		await docs.close(); // `break` doesn't, and the database would keep it open for 10 minutes
	}
	return page;
}

const forgetters: (() => void)[] = [];

/** After a publication, and after an account's deletion, which takes its copies with it. */
export const forgetFirstPages = () => forgetters.forEach((forget) => forget());

/** Keeps the first page for a while, by its limit: everyone who opens the library asks for it. */
function keepFirstPage<T>(read: (limit: number, last?: Last) => Promise<T>) {
	const firstPages = new Map<number, { page: Promise<T>; until: number }>();
	forgetters.push(() => firstPages.clear());
	return ({ limit, before, beforeId }: QueryOf<typeof endpoints.listSummaries>): Promise<T> => {
		if (before !== undefined) return read(limit, { before: new Date(before), beforeId });
		const kept = firstPages.get(limit);
		if (kept && performance.now() < kept.until) return kept.page;
		const page = read(limit);
		const first = { page, until: performance.now() + LIBRARY_CACHE_MS };
		firstPages.set(limit, first);
		page.catch(() => firstPages.get(limit) === first && firstPages.delete(limit));
		return page;
	};
}

const listSummaries = keepFirstPage(readSummaries);
const listWhole = keepFirstPage(readPage);

export function register(route: Route, logger: Logger): void {
	route(endpoints.listSummaries, ({ query }) => listSummaries(query));

	route(endpoints.getPublished, async ({ params: { id } }) => {
		const doc = await PublicProtocol.findOne({ id }, WITHOUT_AUTHOR_ID).lean();
		if (!doc) throw new HttpError(404, "not_found", "This protocol is no longer in the library.");
		return toBody(doc);
	});

	route(endpoints.listLibrary, ({ query }) => listWhole(query));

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
