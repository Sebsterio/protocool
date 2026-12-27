import { useLiveQuery } from "dexie-react-hooks";

import { db } from "./db.ts";
import { readShownDevice } from "./device.ts";
import { getMeta, getMode, setMeta } from "./meta.ts";

export function canWelcome() {
	return db.transaction("r", db.meta, db.entries, async () => {
		if (await getMeta("welcomeEnded")) return false;
		const mode = await getMode();
		if (mode !== "guest" && !(mode === "account" && (await getMeta("firstSyncComplete"))))
			return false;
		// Includes history from before A-40. A tombstone means there was a first entry too.
		return (await db.entries.count()) === 0;
	});
}
export const useWelcome = () => useLiveQuery(canWelcome);

export const dismissWelcome = () =>
	db.transaction("rw", db.meta, async () => {
		await readShownDevice();
		await setMeta("welcomeEnded", true);
	});
