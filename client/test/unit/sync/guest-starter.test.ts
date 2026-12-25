// #423 (audit B1-01), decided by the user on 2026-12-25: a guest who has edited the starter protocol and logs in keeps
// both, the account's as the starter and their own as another protocol.
import { db } from "@/data/db.ts";
import { joinDevice } from "@/data/local-data.ts";
import { countPending, getMeta, setMode } from "@/data/meta.ts";
import { deleteProtocol, ensureStarter } from "@/data/protocols.ts";
import { starterProtocol } from "@/data/starter-protocol.ts";
import { syncNow } from "@/sync/sync-service.ts";
import { formatHlc } from "@app/shared";
import type { Hlc, ProtocolData, PulledChange } from "@app/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { REMOTE_NODE, entryData, line, remoteStamp, target } from "../support/builders.ts";
import { saveEntry } from "../support/entries.ts";
import { fakeSyncServer, page, storedFrom } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { USER, syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const fake = fakeSyncServer();
const harness = syncHarness();

const STARTER = "standard";
const CLIMBING = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const DAY = "2026-12-03";
const FLOOR = formatHlc({ wall: 0, counter: 0, node: REMOTE_NODE });
const without = (...names: string[]) =>
	starterProtocol.targets.filter(({ name }) => !names.includes(name));

/** The account's starter, edited long before the guest's. */
const accounts: ProtocolData = {
	...starterProtocol,
	name: "My training",
	targets: [...without("arms"), target(CLIMBING, "Climbing")],
};
const pulledStarter = (data: ProtocolData, hlc: Hlc = remoteStamp(-86_400_000)): PulledChange => ({
	type: "protocol",
	id: STARTER,
	hlc,
	deleted: false,
	data,
	rev: 1,
});

const saved = async () =>
	(await db.protocols.toArray()).flatMap(({ id, data }) => (data ? [{ id, ...data }] : []));
const entryIds = async () =>
	(await db.entries.toArray()).filter((e) => !e.deleted).map(({ id }) => id);
const logIn = async () => {
	await joinDevice(USER);
	harness.start();
	await syncNow();
};
const sentIds = () => fake.pushes().flatMap(({ changes }) => changes.map(({ id }) => id));

beforeEach(async () => {
	await db.meta.delete("accountId"); // the harness has joined the device already
	await setMode("guest");
	await ensureStarter();
});

describe("#423: a guest with an edited starter protocol logs in", () => {
	it("the account's starter stays, and the guest's becomes another protocol", async () => {
		const guests = { ...starterProtocol, name: "Guest's plan", targets: without("chest") };
		await saveProtocol(STARTER, guests);
		fake.pull(0, page([pulledStarter(accounts)], 1));
		fake.push(0, storedFrom(2));
		fake.nothingNewAfter(3);
		await logIn();

		const all = await saved();
		expect(all).toHaveLength(2);
		expect(all.find(({ id }) => id === STARTER)).toEqual({ id: STARTER, ...accounts });
		const copy = all.find(({ id }) => id !== STARTER);
		expect(copy?.name).toBe("Guest's plan");
		expect(copy?.targets.map(({ name }) => name)).toEqual(guests.targets.map(({ name }) => name));
		// A target belongs to one protocol (ADR 0033)
		const starterIds = new Set(starterProtocol.targets.map(({ id }) => id));
		expect(copy?.targets.some(({ id }) => starterIds.has(id))).toBe(false);
		expect(sentIds()).toEqual([copy?.id, "settings"]);
		expect(await countPending()).toBe(0);
	});

	it("entries stay on the targets that the account's starter has, and otherwise move to the copy's", async () => {
		const [cardio] = starterProtocol.targets;
		if (!cardio) throw new Error("no target");
		const steps = { id: "cardio-steps", label: "steps", type: "number" as const, default: 5 };
		const guests = [{ ...cardio, metrics: [...cardio.metrics, steps] }, ...without("cardio")];
		await saveProtocol(STARTER, { ...starterProtocol, targets: guests });
		const save = (id: string, values = {}) =>
			saveEntry(DAY, id, entryData(DAY, id, { details: [line(true, values)] }));
		await save("standard-chest", { "chest-reps": 5 });
		await save("standard-arms", { "arms-reps": 6 }); // the account's starter has no arms
		await save("standard-cardio", { "cardio-steps": 7 }); // nor steps

		// The account's own cardio of that day comes on a page before its starter
		const own = entryData(DAY, "standard-cardio", { details: [], notes: "ran" });
		const ownCardio: PulledChange = {
			type: "entry",
			id: `${DAY}:standard-cardio`,
			hlc: remoteStamp(-86_400_000),
			deleted: false,
			data: own,
			rev: 1,
		};
		const starter = { ...pulledStarter(accounts), rev: 2 };
		fake.pull(0, page([ownCardio], 1, true));
		fake.pull(1, page([starter], 2));
		fake.push(0, (request) => {
			const stored = storedFrom(3)(request);
			return { ...stored, changes: [ownCardio, starter, ...stored.changes] };
		});
		fake.nothingNewAfter(7);
		await logIn();

		const copy = (await saved()).find(({ id }) => id !== STARTER);
		const newId = (name: string) => copy?.targets.find((t) => t.name === name)?.id;
		expect((await entryIds()).sort()).toEqual(
			[
				`${DAY}:standard-chest`,
				`${DAY}:${newId("arms")}`,
				`${DAY}:${newId("cardio")}`,
				`${DAY}:standard-cardio`,
			].sort()
		);
		expect((await db.entries.get(`${DAY}:standard-cardio`))?.data).toEqual(own);
		expect((await db.entries.get(`${DAY}:${newId("cardio")}`))?.data?.details).toEqual([
			line(true, { "cardio-steps": 7 }),
		]);
		expect(sentIds()).not.toContain(`${DAY}:standard-arms`);
	});

	it("a copy with the same name as the account's starter says whose it is", async () => {
		await saveProtocol(STARTER, { ...starterProtocol, targets: without("chest") });
		fake.pull(0, page([pulledStarter({ ...accounts, name: starterProtocol.name })], 1));
		fake.push(0, storedFrom(2));
		fake.nothingNewAfter(3);
		await logIn();
		expect((await saved()).map(({ name }) => name).sort()).toEqual([
			"Standard protocol",
			"Standard protocol (guest)",
		]);
	});

	it("a guest's deletion of the starter doesn't delete the account's", async () => {
		await saveProtocol(CLIMBING, { ...starterProtocol, targets: [target(CLIMBING)] });
		await deleteProtocol(STARTER, db, { deleteData: true });
		fake.pull(0, page([pulledStarter(accounts, FLOOR)], 1));
		fake.push(0, storedFrom(2));
		fake.nothingNewAfter(11);
		await logIn();
		expect(sentIds()).not.toContain(STARTER);
		expect((await saved()).find(({ id }) => id === STARTER)?.name).toBe("My training");
	});

	it.each([
		["has no starter yet", []],
		["has one that nobody has edited", [pulledStarter(starterProtocol, FLOOR)]],
	])("without a second protocol when the account %s", async (_when, changes) => {
		await saveProtocol(STARTER, { ...starterProtocol, name: "Guest's plan" });
		fake.pull(0, page(changes, changes.length));
		fake.push(changes.length, storedFrom(5));
		fake.nothingNewAfter(6);
		await logIn();
		expect((await saved()).map(({ id, name }) => [id, name])).toEqual([[STARTER, "Guest's plan"]]);
		expect(sentIds()).toContain(STARTER);
	});

	it("still waits for the account's starter when the first pull has no answer", async () => {
		await saveProtocol(STARTER, { ...starterProtocol, name: "Guest's plan" });
		fake.pull(0, "network error");
		fake.pull(0, "network error");
		await logIn();
		expect(fake.pushes()).toEqual([]);
		expect(await getMeta("hasGuestStarter")).toBe(true);
	});

	it("the data of an account that comes back after guest mode joins as before", async () => {
		await joinDevice(USER);
		await setMode("guest");
		await saveProtocol(STARTER, { ...starterProtocol, name: "My plan" });
		await joinDevice(USER);
		expect(await getMeta("hasGuestStarter")).not.toBe(true);
	});
});
