import { resetAppearance } from "@/data/appearance.ts";
import { db } from "@/data/db.ts";
import { readDevice } from "@/data/device.ts";
import { getMeta, getPosition, setMode } from "@/data/meta.ts";
import { applyResponse } from "@/data/sync-store.ts";
import { canWelcome, dismissWelcome } from "@/data/welcome.ts";
import { expect, it } from "vitest";

import { TARGET_X, entryData, remoteStamp } from "../support/builders.ts";
import { page } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";

freshDatabasePerTest();

it.each([true, false])(
	"A-40: no flash before the last page of first sync (has entry: %s)",
	async (hasEntry) => {
		await setMode("account");
		const device = await readDevice();
		expect(await canWelcome()).toBe(false);
		await applyResponse(device, page([], 1, true), [], await getPosition());
		expect(await canWelcome()).toBe(false);
		const date = "2023-02-01";
		await applyResponse(
			device,
			page(
				hasEntry
					? [
							{
								type: "entry",
								id: date + ":" + TARGET_X,
								rev: 2,
								deleted: false,
								hlc: remoteStamp(0, 1),
								data: entryData(date, TARGET_X),
							},
						]
					: [],
				2
			),
			[],
			await getPosition()
		);
		expect(await canWelcome()).toBe(!hasEntry);
		if (hasEntry) expect(await getMeta("welcomeEnded")).toBe(true);
	}
);

it("A-40: dismissal survives resetting settings and never enters the outbox", async () => {
	await setMode("guest");
	expect(await canWelcome()).toBe(true);
	await dismissWelcome();
	resetAppearance();
	expect(await canWelcome()).toBe(false);
	expect(await db.outbox.count()).toBe(0);
});
