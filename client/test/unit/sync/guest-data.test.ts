// #423 (audit B1-01), decided by the user on 2026-12-25: a guest who has edited the starter protocol and logs in keeps
// both, the account's as the starter and their own as another protocol. Their deletions stay theirs.
import { db } from "@/data/db.ts";
import { isJoining } from "@/data/guest-data.ts";
import { joinDevice } from "@/data/local-data.ts";
import { countPending, getMeta, setMeta, setMode } from "@/data/meta.ts";
import { deleteTargetFrom } from "@/data/protocol-edits.ts";
import type { Target } from "@/data/protocol-targets.ts";
import { deleteProtocol, ensureStarter, setCurrentProtocol } from "@/data/protocols.ts";
import { starterProtocol } from "@/data/starter-protocol.ts";
import { getSyncStatus, holdEntry, syncNow } from "@/sync/sync-service.ts";
import { formatHlc } from "@app/shared";
import type { Hlc, ProtocolData, PulledChange } from "@app/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { until } from "../support/async.ts";
import {
	ID_A,
	ID_B,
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

const chestLike = target("dddddddd-dddd-4ddd-8ddd-dddddddddddd", "Grip");
const relabel = (t: Target, from: string, to: string): Target => ({
	...t,
	metrics: t.metrics.map((m) => (m.label === from ? { ...m, label: to } : m)),
});

/** The account's starter, edited long before the guest's. */
const accounts: ProtocolData = {
	...starterProtocol,
	name: "My training",
	targets: [...without("Shoulders"), target(CLIMBING, "Climbing")],
};
const pulledProtocol = (id: string, data: ProtocolData, hlc: Hlc, rev: number): PulledChange => ({
	type: "protocol",
	id,
	hlc,
	deleted: false,
	data,
	rev,
});
const pulledStarter = (data: ProtocolData, hlc: Hlc = remoteStamp(-86_400_000)) =>
	pulledProtocol(STARTER, data, hlc, 1);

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
		const guests = { ...starterProtocol, name: "Guest's plan", targets: without("Chest") };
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
		const cardio = starterProtocol.targets.find(({ name }) => name === "Cardio");
		if (!cardio) throw new Error("no target");
		const steps = { id: "cardio-steps", label: "steps", type: "number" as const, default: 5 };
		const guests = [{ ...cardio, metrics: [...cardio.metrics, steps] }, ...without("Cardio")];
		await saveProtocol(STARTER, { ...starterProtocol, targets: guests });
		await log("standard-chest", { "chest-reps": 5 });
		await log("standard-shoulders", { "shoulders-reps": 6 }); // the account's starter has no shoulders
		await log("standard-cardio", { "cardio-steps": 7 }); // nor steps
		// The account's own cardio of that day is newer, but the guest's isn't about the same target
		const ownCardio = pulledEntry("standard-cardio", 1, 1000);
		accountHas(ownCardio, pulledStarter(accounts));
		await logIn();

		const [shoulders, newCardio] = [await copysTarget("Shoulders"), await copysTarget("Cardio")];
		expect((await entryIds()).sort()).toEqual(
			[shoulders, newCardio, "standard-cardio", "standard-chest"].map((id) => `${DAY}:${id}`).sort()
		);
		expect((await db.entries.get(`${DAY}:standard-cardio`))?.data?.notes).toBe("the account's");
		expect((await db.entries.get(`${DAY}:${newCardio}`))?.data?.details).toEqual([
			line(true, { "cardio-steps": 7 }),
		]);
		expect(sentIds()).not.toContain(`${DAY}:standard-shoulders`);
	});

	it.each([
		["join", "a large number", { type: "large-number" as const, default: 5 }],
		["don't join", "a checkbox", { type: "checkbox" as const, default: false }],
	])(
		"A-27, P-27: values of a number %s the account's target when its metric is %s",
		async (outcome, _, changed) => {
			const isJoined = outcome === "join";
			await log("standard-chest", { "chest-reps": 5 });
			const targets = accounts.targets.map((target) => ({
				...target,
				metrics: target.metrics.map((m) => (m.id === "chest-reps" ? { ...m, ...changed } : m)),
			}));
			accountHas(own, pulledStarter({ ...accounts, targets }));
			await logIn();
			expect((await entryIds()).includes(`${DAY}:standard-chest`)).toBe(isJoined);
			expect(await saved()).toHaveLength(isJoined ? 1 : 2);
		}
	);

	it("an unedited starter gets a copy only for entries that the account's has no target for", async () => {
		await log("standard-chest", { "chest-reps": 5 });
		accountHas(own, pulledStarter(accounts));
		await logIn();
		expect(await names()).toEqual(["My training"]);
	});

	it("an unedited starter with such entries: they show in the copy", async () => {
		await log("standard-shoulders", { "shoulders-reps": 6 });
		accountHas(own, pulledStarter({ ...accounts, name: starterProtocol.name }));
		await logIn();
		expect(await names()).toEqual(["Standard protocol", "Standard protocol (guest)"]);
		expect(await entryIds()).toContain(`${DAY}:${await copysTarget("Shoulders")}`);
	});

	it("an account that has deleted its starter doesn't delete the guest's", async () => {
		await saveProtocol(STARTER, { ...starterProtocol, name: "Guest's plan" });
		await log("standard-shoulders", { "shoulders-reps": 6 });
		const deleted = { type: "protocol", id: STARTER, deleted: true, rev: 2 } as const;
		accountHas(own, { ...deleted, hlc: remoteStamp(1000) });
		await logIn();
		expect(await names()).toEqual(["Guest's plan"]);
		expect(await copysTarget("Shoulders")).not.toBe("standard-shoulders");
		expect(await entryIds()).toContain(`${DAY}:${await copysTarget("Shoulders")}`);
	});

	it("a guest's deletions delete nothing of the account's: starter, entries, archived targets", async () => {
		await log("standard-shoulders", { "shoulders-reps": 6 });
		await saveProtocol(ID_A, protocolData("Mine"));
		await deleteProtocol(STARTER, db, { deleteData: true });
		const shoulders = starterProtocol.targets.find(({ name }) => name === "Shoulders");
		if (!shoulders) throw new Error("no shoulders");
		const archived: PulledChange = {
			type: "archivedTarget",
			id: shoulders.id,
			hlc: remoteStamp(-86_400_000),
			deleted: false,
			data: { target: shoulders, protocolId: STARTER, protocolName: "My training" },
			rev: 2,
		};
		accountHas(pulledEntry("standard-shoulders", 1), archived, {
			...pulledStarter(accounts),
			rev: 3,
		});
		await logIn();
		expect(sentIds()).toEqual([ID_A, "settings"]);
		expect(await names()).toEqual(["Mine", "My training"]);
		expect((await db.archivedTargets.get(shoulders.id))?.deleted).toBe(false);
		expect(await entryIds()).toEqual([`${DAY}:standard-shoulders`]);
	});

	it("an account's later deletion of its own entry doesn't delete the guest's of the same day", async () => {
		await log("standard-back", { "back-reps": 6 });
		const deletion: PulledChange = {
			type: "entry",
			id: `${DAY}:standard-back`,
			hlc: remoteStamp(1000),
			deleted: true,
			rev: 1,
		};
		accountHas(deletion, { ...pulledStarter(accounts), rev: 2 });
		await logIn();
		expect(await entryIds()).toEqual([`${DAY}:standard-back`]);
		expect(sentIds()).toContain(`${DAY}:standard-back`);
	});

	it("an entry that the account deleted and wrote again between two pages counts as it is on the later one", async () => {
		await log("standard-back", { "back-reps": 6 });
		const deletion: PulledChange = {
			type: "entry",
			id: `${DAY}:standard-back`,
			hlc: remoteStamp(1000),
			deleted: true,
			rev: 1,
		};
		accountHas(
			deletion,
			{ ...pulledStarter(accounts), rev: 2 },
			pulledEntry("standard-back", 3, 2000)
		);
		await saveProtocol(ID_A, protocolData("Mine"));
		await logIn();
		expect((await db.entries.get(`${DAY}:standard-back`))?.data?.notes).toBe("the account's");
		expect(sentIds()).not.toContain(`${DAY}:standard-back`);
	});

	it("a target that the guest archived goes with the copy, unless the account uses it", async () => {
		await saveProtocol(STARTER, { ...starterProtocol, name: "Guest's plan" });
		for (const id of ["standard-shoulders", "standard-chest"]) await deleteTargetFrom(STARTER, id);
		accountHas(own, pulledStarter(accounts));
		await logIn();
		const { id, name } = (await copy()) ?? {};
		const archived = await db.archivedTargets.toArray();
		expect(archived.map((r) => [r.id, r.data?.protocolId, r.data?.protocolName])).toEqual([
			["standard-shoulders", id, name],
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

	it("an unedited account's starter also stays when the guest's lacks a target that it has entries on", async () => {
		await saveProtocol(STARTER, {
			...starterProtocol,
			name: "Mine",
			targets: without("Shoulders"),
		});
		accountHas(pulledEntry("standard-shoulders", 1), pulledStarter(starterProtocol, FLOOR));
		await logIn();
		expect(await names()).toEqual(["Mine", "Standard protocol"]);
	});

	it.each([
		["the target", (t: Target): Target => ({ ...t, name: "Swimming" })],
		["a metric", (t: Target): Target => relabel(t, "kg", "lbs")],
		["the target in the account", (t: Target): Target => t],
	])("an entry doesn't join another exercise after a rename of %s", async (which, rename) => {
		const chest = without().find(({ name }) => name === "Chest");
		if (!chest) throw new Error("no chest");
		const guests = { ...starterProtocol, targets: [rename(chest), ...without("Chest")] };
		if (rename(chest) !== chest) await saveProtocol(STARTER, guests);
		await log("standard-chest", { "chest-kg": 40 });
		const isAccounts = which === "the target in the account";
		const theirs = isAccounts ? [{ ...chest, name: "Rowing" }, ...without("Chest")] : without();
		accountHas(pulledEntry("standard-chest", 1), pulledStarter({ ...accounts, targets: theirs }));
		await logIn();
		expect((await db.entries.get(`${DAY}:standard-chest`))?.data?.notes).toBe("the account's");
		const moved = await copysTarget(rename(chest).name);
		expect((await db.entries.get(`${DAY}:${moved}`))?.data?.details).toEqual([
			line(true, { "chest-kg": 40 }),
		]);
	});

	it("entries don't join a target that the account has hidden", async () => {
		await log("standard-chest", { "chest-reps": 5 });
		const targets = starterProtocol.targets.map((t) =>
			t.name === "Chest" ? { ...t, hidden: true as const } : t
		);
		accountHas(own, pulledStarter({ ...accounts, targets }));
		await logIn();
		expect(await entryIds()).toContain(`${DAY}:${await copysTarget("Chest")}`);
	});

	it("the account's version of a library protocol stays, and the guest's becomes another protocol", async () => {
		const library = protocolData("Climbing plan", [target(CLIMBING, "Climbing")]);
		await saveProtocol(ID_A, library);
		const customised = { ...library, targets: [target(CLIMBING, "Climbing"), chestLike] };
		accountHas(own, pulledProtocol(ID_A, customised, remoteStamp(-86_400_000), 2));
		await logIn();
		expect((await db.protocols.get(ID_A))?.data).toEqual(customised);
		expect(await names()).toEqual(["Climbing plan", "Climbing plan (guest)", "Standard protocol"]);
		expect(sentIds()).not.toContain(ID_A);
	});

	it("the same library protocol on both sides is one protocol", async () => {
		const library = protocolData("Climbing plan", [target(CLIMBING, "Climbing")]);
		await saveProtocol(ID_A, library);
		accountHas(own, pulledProtocol(ID_A, library, remoteStamp(-86_400_000), 2));
		await logIn();
		expect(await names()).toEqual(["Climbing plan", "Standard protocol"]);
	});

	describe("a target that both have archived, or one has archived and the other uses", () => {
		const shoulders = starterProtocol.targets.find(({ name }) => name === "Shoulders");
		if (!shoulders) throw new Error("no shoulders");
		const band = { id: "shoulders-band", label: "band", type: "number" as const, default: 5 };
		const withBand = { ...shoulders, metrics: [...shoulders.metrics.slice(0, 2), band] };
		const archivedArms = (of: Target): PulledChange => ({
			type: "archivedTarget",
			id: shoulders.id,
			hlc: remoteStamp(-86_400_000),
			deleted: false,
			data: { target: of, protocolId: STARTER, protocolName: "My training" },
			rev: 1,
		});

		it("the account's own definition stays, and the guest's matching entries join it", async () => {
			await log(shoulders.id, { "shoulders-reps": 6 });
			await deleteTargetFrom(STARTER, shoulders.id);
			accountHas(archivedArms(withBand), { ...pulledStarter(accounts), rev: 2 });
			await logIn();
			const archived = (await db.archivedTargets.toArray()).map(({ id, data }) => [
				id,
				data?.target.metrics,
			]);
			expect(archived).toEqual([[shoulders.id, withBand.metrics]]);
			expect(await entryIds()).toEqual([`${DAY}:${shoulders.id}`]);
		});

		it.each([
			["deletes the target", () => deleteTargetFrom(STARTER, shoulders.id)],
			["deletes the protocol and keeps its data", () => deleteProtocol(STARTER)],
		])("entries with a metric of the guest's own keep it: the guest %s", async (_how, remove) => {
			await saveProtocol(ID_B, protocolData("Mine"));
			await saveProtocol(STARTER, {
				...starterProtocol,
				targets: [withBand, ...without("Shoulders")],
			});
			await log(shoulders.id, { "shoulders-band": 7 });
			await remove();
			accountHas(own, pulledStarter({ ...accounts, targets: without() }));
			await logIn();
			const moved = (await db.archivedTargets.toArray()).find(
				({ data }) => data?.target.name === "Shoulders"
			);
			expect(moved?.id).not.toBe(shoulders.id);
			expect(moved?.data?.target).toEqual({ ...withBand, id: moved?.id });
			expect(await entryIds()).toContain(`${DAY}:${moved?.id}`);
			expect(await entryIds()).not.toContain(`${DAY}:${shoulders.id}`);
		});
	});

	it("a target that the guest archived keeps its entries when their starter replaces the account's unedited one", async () => {
		await log("standard-shoulders", { "shoulders-reps": 6 });
		await deleteTargetFrom(STARTER, "standard-shoulders");
		accountHas(own, pulledStarter(starterProtocol, FLOOR));
		await logIn();
		expect(await names()).toEqual(["Standard protocol"]);
		expect((await db.archivedTargets.get("standard-shoulders"))?.data?.target.name).toBe(
			"Shoulders"
		);
		expect(await entryIds()).toContain(`${DAY}:standard-shoulders`);
	});

	it("entries stay in the Tracker when an archived version of their target exists too", async () => {
		const [cardio, ...others] = starterProtocol.targets;
		if (!cardio) throw new Error("no target");
		const targets = [{ ...cardio, name: "Swimming" }, ...others];
		await saveProtocol(STARTER, { ...starterProtocol, targets });
		await log("standard-cardio", { "cardio-km": 1 });
		await deleteProtocol(STARTER); // their only one, so the starter comes back with the same target ids
		accountHas(own, pulledStarter(accounts));
		await logIn();
		expect(await entryIds()).toContain(`${DAY}:standard-cardio`);
	});

	it("a server restored between two pages starts it over", async () => {
		fake.pull(0, { ...page([own], 1, true), epoch: ID_A });
		fake.pull(1, { ...page([], 1), epoch: ID_B });
		await saveProtocol(STARTER, { ...starterProtocol, name: "Guest's plan" });
		accountHas(own, pulledStarter(accounts));
		await logIn();
		expect(await names()).toEqual(["Guest's plan", "My training"]);
	});

	it("waits while an entry is being edited, which could move under the user's hands", async () => {
		await log("standard-shoulders", { "shoulders-reps": 6 });
		const hold = holdEntry(DAY, "standard-shoulders");
		await logIn();
		expect(await isJoining()).toBe(true);
		expect(await entryIds()).toEqual([`${DAY}:standard-shoulders`]);
		accountHas(own, pulledStarter(accounts));
		hold.release();
		await until(async () => !(await isJoining()));
		expect(await entryIds()).toContain(`${DAY}:${await copysTarget("Shoulders")}`);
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
