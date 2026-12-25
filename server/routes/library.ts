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
import { isDeepStrictEqual } from "node:util";
import type { Logger } from "pino";

import { type AccountLimits, LIBRARY_CACHE_MS } from "../limits.ts";
import { HttpError } from "../middleware/errors.ts";
import PublicProtocol from "../models/public-protocol.ts";
import PublishCounter from "../models/publish-counter.ts";
import { accountLimits, lockOwner } from "../owner.ts";
import type { Handler, Route } from "../route.ts";
import { requireOn } from "../switches.ts";

const READ_AT_ONCE = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Counts a publication or an update, or throws when the account has made all it may in a day. After `lockOwner`, so two requests can't both fit. */
async function countChange(
	userId: mongoose.Types.ObjectId,
	{ maxPublishedPerDay }: AccountLimits,
	session: ClientSession
): Promise<void> {
	if (maxPublishedPerDay === Infinity) return;
	const now = Date.now();
	const counter = await PublishCounter.findOne({ userId }, null, { session }).lean<{
		changes: Date[];
	}>();
	const today = (counter?.changes ?? []).filter((at) => at.getTime() > now - DAY_MS);
	if (today.length >= maxPublishedPerDay)
		throw new HttpError(
			429,
			"too_many_requests",
			`You can publish and update protocols ${maxPublishedPerDay} times in 24 hours. Please try again later.`
		);
	const changes = [...today, new Date(now)];
	await PublishCounter.updateOne({ userId }, { $set: { changes } }, { session, upsert: true });
}

/** Throws when the account has as many protocols in the library as it may (#134). After `lockOwner` too. */
async function checkRoom(
	authorId: mongoose.Types.ObjectId,
	{ maxPublished }: AccountLimits,
	session: ClientSession
): Promise<void> {
	const total = await PublicProtocol.countDocuments({ authorId }, { session });
	if (total >= maxPublished)
		throw new HttpError(
			403,
			"forbidden",
			`You can have ${maxPublished} protocols in the library at the same time. Unpublish one of yours first, in the public list.`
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

const SHOWN = {
	_id: 0,
	id: 1,
	name: 1,
	author: 1,
	publishedAt: 1,
	updatedAt: 1,
	"targets.name": 1,
	"targets.icon": 1,
} as const;

interface SummaryDoc extends Omit<ProtocolSummary, "publishedAt" | "updatedAt"> {
	publishedAt: Date;
	updatedAt?: Date | null;
}
const toSummary = ({ id, name, author, publishedAt, updatedAt, targets }: SummaryDoc) => ({
	id,
	name,
	author,
	publishedAt: publishedAt.toISOString(),
	...(updatedAt && { updatedAt: updatedAt.toISOString() }),
	targets,
});

/** Only what the list shows is read, because the database's transfer is limited (B2-01). */
async function readSummaries(limit: number, last?: Last): Promise<ProtocolSummary[]> {
	const docs = await PublicProtocol.find(after(last), SHOWN).sort(NEWEST_FIRST).limit(limit).lean();
	return docs.map(toSummary);
}

type Doc = Omit<PublicProtocolBody, "publishedAt" | "updatedAt"> & {
	publishedAt: Date;
	updatedAt?: Date | null;
};
const WITHOUT_AUTHOR = { _id: 0, authorId: 0, protocolId: 0 } as const;

/** What an update can change. */
const contentOf = ({ author, name, description, targets, sources, allowRepublish }: Doc) => ({
	author,
	name,
	description,
	targets,
	sources,
	allowRepublish,
});

const toBody = (doc: Doc): PublicProtocolBody => {
	const {
		id,
		name,
		description,
		targets,
		sources,
		author,
		publishedAt,
		updatedAt,
		allowRepublish,
	} = doc;
	return {
		id,
		name,
		description,
		targets,
		sources,
		author,
		publishedAt: publishedAt.toISOString(),
		...(updatedAt && { updatedAt: updatedAt.toISOString() }),
		allowRepublish,
	};
};

/** Whole protocols, up to `limit` or the size of a page. */
async function readPage(limit: number, last?: Last): Promise<PublicProtocolBody[]> {
	// A few at a time: they can be large, and the rest of a full page isn't needed
	const docs = PublicProtocol.find(after(last), WITHOUT_AUTHOR)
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

/** After every change to the library, and after an account's deletion, which takes its copies with it. */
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

	// Before `getPublished`, whose path would match this one
	route(endpoints.listOwnPublished, async ({ user }) => {
		const authorId = new mongoose.Types.ObjectId(user.id);
		const [docs, { maxPublished }] = await Promise.all([
			PublicProtocol.find({ authorId }, { ...SHOWN, protocolId: 1, allowRepublish: 1 })
				.sort(NEWEST_FIRST)
				.lean(),
			accountLimits(authorId),
		]);
		return {
			published: docs.map((doc) => ({
				...toSummary(doc),
				...(doc.protocolId && { protocolId: doc.protocolId }),
				allowRepublish: doc.allowRepublish,
			})),
			max: maxPublished === Infinity ? null : maxPublished,
		};
	});

	route(endpoints.getPublished, async ({ params: { id } }) => {
		const doc = await PublicProtocol.findOne({ id }, WITHOUT_AUTHOR).lean();
		if (!doc)
			throw new HttpError(
				404,
				"not_found",
				"This protocol was changed or removed. Open the library again to see what is there now."
			);
		return toBody(doc);
	});

	route(endpoints.listLibrary, ({ query }) => listWhole(query));

	route(endpoints.unpublish, async ({ user, params: { id } }) => {
		const authorId = new mongoose.Types.ObjectId(user.id);
		await mongoose.connection.transaction(async (session) => {
			await lockOwner(authorId, session);
			const { deletedCount } = await PublicProtocol.deleteOne({ id, authorId }, { session });
			if (!deletedCount)
				throw new HttpError(
					404,
					"not_found",
					"This protocol was changed or removed meanwhile, so nothing was unpublished. Look at it again first."
				);
		});
		forgetFirstPages();
	});

	const publish: Handler<typeof endpoints.publishToLibrary> = async ({ user, body }) => {
		const id = randomUUID();
		const { protocol, protocolId, allowRepublish } = body;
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
		const content = { author: user.name, ...publishedPart(protocol), allowRepublish };
		let result: string = id;
		await mongoose.connection.transaction(async (session) => {
			result = id; // the transaction can run more than once
			const limits = await lockOwner(authorId, session);
			const copy =
				protocolId !== undefined &&
				(await PublicProtocol.findOne({ authorId, protocolId }, null, { session }).lean());
			if (copy && isDeepStrictEqual(contentOf(copy), content)) {
				result = copy.id;
				return;
			}
			if (!copy) await checkRoom(authorId, limits, session);
			await countChange(authorId, limits, session);
			const now = new Date();
			if (copy)
				// It keeps its place in the list, or people would update to be seen
				await PublicProtocol.updateOne(
					{ _id: copy._id },
					{ $set: { id, ...content, updatedAt: now } },
					{ session }
				);
			else
				await PublicProtocol.create([{ id, authorId, protocolId, ...content, publishedAt: now }], {
					session,
				});
		});
		forgetFirstPages();
		return { id: result };
	};
	route(endpoints.publishToLibrary, publish, () => requireOn("publishing", logger));
}
