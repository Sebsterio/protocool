// #423 (audit B1-01), decided by the user on 2026-12-25: a guest who has edited the starter protocol and logs in keeps
// both, the account's as the starter and their own as another protocol. Their deletions stay theirs.
import { db } from "@/data/db.ts";
import { isJoining } from "@/data/guest-data.ts";
import { joinDevice } from "@/data/local-data.ts";
import { countPending, getMeta, setMeta, setMode } from "@/data/meta.ts";
import { deleteTargetFrom } from "@/data/protocol-edits.ts";
import { deleteProtocol, ensureStarter, setCurrentProtocol } from "@/data/protocols.ts";
import { starterProtocol } from "@/data/starter-protocol.ts";
import { getSyncStatus, syncNow } from "@/sync/sync-service.ts";
import { formatHlc } from "@app/shared";
import type { Hlc, ProtocolData, PulledChange } from "@app/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { until } from "../support/async.ts";
import {
	ID_A,
	REMOTE_NODE,
	entryData,
	line,
	protocolData,
	remoteStamp,
	target,
} from "../support/builders.ts";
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

/** An entry of the account, made `ms` from now. */
const pulledEntry = (id: string, rev: number, ms = -86_400_000): PulledChange => ({
	type: "entry",
	id: `${DAY}:${id}`,
	hlc: remoteStamp(ms),
	deleted: false,
	data: entryData(DAY, id, { details: [], notes: "the account's" }),
	rev,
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

describe("#423: a guest logs in to an account with a starter protocol of its own", () => {
	/** The account's changes come on two pages, the starter on the last. */
	const accountHas = (...changes: PulledChange[]) => {
		const last = changes.length;
		fake.pull(0, page(changes.slice(0, -1), last - 1, true));
		fake.pull(last - 1, page(changes.slice(-1), last));
		fake.push(last, (request) => {
			const stored = storedFrom(last + 1)(request);
			fake.nothingNewAfter(stored.cursor);
			return stored;
		});
	};
	const own = pulledEntry("standard-back", 1);
	const copy = async () => (await saved()).find(({ id }) => id !== STARTER);
	const copysTarget = async (name: string) =>
		(await copy())?.targets.find((t) => t.name === name)?.id;
	const names = async () => (await saved()).map(({ name }) => name).sort();
	const log = (id: string, values = {}) =>
		saveEntry(DAY, id, entryData(DAY, id, { details: [line(true, values)] }));

	it("the account's starter stays, and the guest's edited one becomes another protocol", async () => {
		const guests = { ...starterProtocol, name: "Guest's plan", targets: without("chest") };
		await saveProtocol(STARTER, guests);
		accountHas(own, pulledStarter(accounts));
		await logIn();

		expect(await saved()).toHaveLength(2);
		expect((await saved()).find(({ id }) => id === STARTER)).toEqual({ id: STARTER, ...accounts });
		const guestsCopy = await copy();
		expect(guestsCopy?.name).toBe("Guest's plan");
		expect(guestsCopy?.targets.map(({ name }) => name)).toEqual(
			guests.targets.map(({ name }) => name)
		);
		// A target belongs to one protocol (ADR 0033)
		const starterIds = new Set(starterProtocol.targets.map(({ id }) => id));
		expect(guestsCopy?.targets.some(({ id }) => starterIds.has(id))).toBe(false);
		expect(sentIds()).toEqual([guestsCopy?.id, "settings"]);
		expect(await countPending()).toBe(0);
	});

	it("entries stay on the targets that the account's starter has, and otherwise move to the copy's", async () => {
		const [cardio] = starterProtocol.targets;
		if (!cardio) throw new Error("no target");
		const steps = { id: "cardio-steps", label: "steps", type: "number" as const, default: 5 };
		const guests = [{ ...cardio, metrics: [...cardio.metrics, steps] }, ...without("cardio")];
		await saveProtocol(STARTER, { ...starterProtocol, targets: guests });
		await log("standard-chest", { "chest-reps": 5 });
		await log("standard-arms", { "arms-reps": 6 }); // the account's starter has no arms
		await log("standard-cardio", { "cardio-steps": 7 }); // nor steps
		// The account's own cardio of that day is newer, but the guest's isn't about the same target
		const ownCardio = pulledEntry("standard-cardio", 1, 1000);
		accountHas(ownCardio, pulledStarter(accounts));
		await logIn();

		const [arms, newCardio] = [await copysTarget("arms"), await copysTarget("cardio")];
		expect((await entryIds()).sort()).toEqual(
			[arms, newCardio, "standard-cardio", "standard-chest"].map((id) => `${DAY}:${id}`).sort()
		);
		expect((await db.entries.get(`${DAY}:standard-cardio`))?.data?.notes).toBe("the account's");
		expect((await db.entries.get(`${DAY}:${newCardio}`))?.data?.details).toEqual([
			line(true, { "cardio-steps": 7 }),
		]);
		expect(sentIds()).not.toContain(`${DAY}:standard-arms`);
	});

	it("an unedited starter gets a copy only for entries that the account's has no target for", async () => {
		await log("standard-chest", { "chest-reps": 5 });
		accountHas(own, pulledStarter(accounts));
		await logIn();
		expect(await names()).toEqual(["My training"]);
	});

	it("an unedited starter with such entries: they show in the copy", async () => {
		await log("standard-arms", { "arms-reps": 6 });
		accountHas(own, pulledStarter({ ...accounts, name: starterProtocol.name }));
		await logIn();
		expect(await names()).toEqual(["Standard protocol", "Standard protocol (guest)"]);
		expect(await entryIds()).toContain(`${DAY}:${await copysTarget("arms")}`);
	});

	it("an account that has deleted its starter doesn't delete the guest's", async () => {
		await saveProtocol(STARTER, { ...starterProtocol, name: "Guest's plan" });
		await log("standard-arms", { "arms-reps": 6 });
		const deleted = { type: "protocol", id: STARTER, deleted: true, rev: 2 } as const;
		accountHas(own, { ...deleted, hlc: remoteStamp(1000) });
		await logIn();
		expect(await names()).toEqual(["Guest's plan"]);
		expect(await copysTarget("arms")).not.toBe("standard-arms");
		expect(await entryIds()).toContain(`${DAY}:${await copysTarget("arms")}`);
	});

	it("a guest's deletions delete nothing of the account's: starter, entries, archived targets", async () => {
		await log("standard-arms", { "arms-reps": 6 });
		await saveProtocol(ID_A, protocolData("Mine"));
		await deleteProtocol(STARTER, db, { deleteData: true });
		const arms = starterProtocol.targets.find(({ name }) => name === "arms");
		if (!arms) throw new Error("no arms");
		const archived: PulledChange = {
			type: "archivedTarget",
			id: arms.id,
			hlc: remoteStamp(-86_400_000),
			deleted: false,
			data: { target: arms, protocolId: STARTER, protocolName: "My training" },
			rev: 2,
		};
		accountHas(pulledEntry("standard-arms", 1), archived, { ...pulledStarter(accounts), rev: 3 });
		await logIn();
		expect(sentIds()).toEqual([ID_A, "settings"]);
		expect(await names()).toEqual(["Mine", "My training"]);
		expect((await db.archivedTargets.get(arms.id))?.deleted).toBe(false);
		expect(await entryIds()).toEqual([`${DAY}:standard-arms`]);
	});

	it("a target that the guest archived goes with the copy, unless the account uses it", async () => {
		await saveProtocol(STARTER, { ...starterProtocol, name: "Guest's plan" });
		for (const id of ["standard-arms", "standard-chest"]) await deleteTargetFrom(STARTER, id);
		accountHas(own, pulledStarter(accounts));
		await logIn();
		const { id, name } = (await copy()) ?? {};
		const archived = await db.archivedTargets.toArray();
		expect(archived.map((r) => [r.id, r.data?.protocolId, r.data?.protocolName])).toEqual([
			["standard-arms", id, name],
		]);
	});

	it("the account keeps its choice of the current protocol when the guest's was the starter", async () => {
		await saveProtocol(STARTER, { ...starterProtocol, name: "Guest's plan" });
		await setCurrentProtocol(STARTER);
		const settings: PulledChange = {
			type: "settings",
			id: "settings",
			hlc: remoteStamp(-86_400_000),
			deleted: false,
			data: { currentProtocolId: ID_A },
			rev: 1,
		};
		accountHas(settings, pulledStarter(accounts));
		await logIn();
		expect((await db.settings.get("settings"))?.data?.currentProtocolId).toBe(ID_A);
	});

	it.each([
		["has no starter yet", own],
		["has one that nobody has edited", { ...pulledStarter(starterProtocol, FLOOR), rev: 2 }],
	])("no second protocol when the account %s", async (_when, last) => {
		await saveProtocol(STARTER, { ...starterProtocol, name: "Guest's plan" });
		accountHas(pulledEntry("standard-chest", 1), { ...last, rev: 2 });
		await logIn();
		expect((await saved()).map(({ id, name }) => [id, name])).toEqual([[STARTER, "Guest's plan"]]);
		expect(sentIds()).toContain(STARTER);
	});

	it("an unedited account's starter also stays when the guest's lacks one of its targets", async () => {
		await saveProtocol(STARTER, { ...starterProtocol, name: "Mine", targets: without("arms") });
		accountHas(own, pulledStarter(starterProtocol, FLOOR));
		await logIn();
		expect(await names()).toEqual(["Mine", "Standard protocol"]);
	});

	it("nothing is stored or sent until all of the account's data has come, and edits meanwhile count", async () => {
		fake.pull(0, page([own], 1, true));
		fake.pull(1, "network error");
		await joinDevice(USER);
		harness.start();
		await until(() => getSyncStatus() === "error");
		expect(await entryIds()).toEqual([]);
		expect(fake.pushes()).toEqual([]);

		// Edited after the log-in, with the account's starter still unknown
		await saveProtocol(STARTER, { ...starterProtocol, name: "Edited meanwhile" });
		accountHas(own, pulledStarter(accounts));
		await syncNow();
		expect(await names()).toEqual(["Edited meanwhile", "My training"]);
		expect(await getMeta("isJoining")).toBe(false);
	});

	it("data that already has an owner joins as before", async () => {
		await setMeta("accountId", USER);
		await saveProtocol(STARTER, { ...starterProtocol, name: "My plan" });
		await joinDevice(USER);
		expect(await isJoining()).toBe(false);
	});
});
