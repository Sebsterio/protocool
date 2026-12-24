// What the Statistics page is computed from (S-7 to S-9).
import type { ArchivedTargetData, EntryData } from "@app/shared";
import { useLiveQuery } from "dexie-react-hooks";

import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { getCurrentProtocol, listSavedProtocols } from "./protocols.ts";
import type { SavedProtocol } from "./protocols.ts";

export interface StatisticsData {
	/** The current protocol; null when nothing is saved. */
	protocol: SavedProtocol | null;
	/** The archived targets that have entries, by name (S-9). */
	archived: ArchivedTargetData[];
	/** Every entry of the current protocol's targets and of the archived ones, by date. */
	entries: EntryData[];
}

/**
 * Reads it in one transaction, so that the parts fit together. A target counts as archived when it has a live record and
 * is in no saved protocol (ADR 0039). An entry whose target is neither is left out (S-8).
 */
export const readStatistics = (database: AppDatabase = db): Promise<StatisticsData> =>
	database.transaction(
		"r",
		[database.protocols, database.settings, database.archivedTargets, database.entries],
		async () => {
			const protocol = (await getCurrentProtocol(database)) ?? null;
			const saved = await listSavedProtocols(database);
			const savedIds = new Set(saved.flatMap(({ targets }) => targets.map(({ id }) => id)));
			const records = (await database.archivedTargets.toArray()).flatMap(({ deleted, data }) =>
				!deleted && data && !savedIds.has(data.target.id) ? [data] : []
			);

			const ids = [...(protocol?.targets ?? []), ...records.map(({ target }) => target)].map(
				({ id }) => id
			);
			// One query each: `anyOf` reads row by row, which is slow after years of entries
			const rows = await Promise.all(
				ids.map((id) => database.entries.where("targetId").equals(id).toArray())
			);
			const entries = rows
				.flat()
				.flatMap(({ deleted, data }) => (!deleted && data ? [data] : []))
				.sort((a, b) => a.date.localeCompare(b.date));

			const withEntries = new Set(entries.map(({ targetId }) => targetId));
			const archived = records
				.filter(({ target }) => withEntries.has(target.id))
				.sort((a, b) => a.target.name.localeCompare(b.target.name));
			return { protocol, archived, entries };
		}
	);

/** `undefined` while loading. */
export const useStatistics = () => useLiveQuery(() => readStatistics());
