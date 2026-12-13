import { type PublicProtocol as PublicProtocolBody, endpoints } from "@workout-optimizer/shared";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

import PublicProtocol from "../models/public-protocol.ts";
import type { Route } from "../route.ts";

const LIBRARY_PAGE = 20;

export function register(route: Route): void {
	route(endpoints.listLibrary, async () => {
		const docs = await PublicProtocol.find({}, { _id: 0, authorId: 0 })
			.sort({ publishedAt: -1 })
			.limit(LIBRARY_PAGE)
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
		await PublicProtocol.create({
			id,
			authorId: new mongoose.Types.ObjectId(user.id),
			author: user.name,
			name: protocol.name,
			description: protocol.description,
			targets,
			sources: protocol.sources,
			allowRepublish,
			publishedAt: new Date(),
		});
		return { id };
	});
}
