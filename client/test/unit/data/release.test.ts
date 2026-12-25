// A hidden tab lets go of the database, so that one a phone has suspended can't keep a new version from upgrading it (#466).
import { db } from "@/data/db.ts";
import { watchDevice } from "@/data/device.ts";
import { getMeta, setMeta } from "@/data/meta.ts";
import { RELEASE_MS, releaseWhenHidden } from "@/data/release.ts";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { flushIo, until } from "../support/async.ts";
import { freshDatabasePerTest, openTab } from "../support/fresh-db.ts";

freshDatabasePerTest();

const setVisibility = (state: DocumentVisibilityState) =>
	vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
const show = (state: DocumentVisibilityState) => {
	setVisibility(state);
	document.dispatchEvent(new Event("visibilitychange"));
};

/** For checks that something did not happen: the release waits for a real task. */
const longEnough = () => new Promise((resolve) => setTimeout(resolve, 20));

let stop: () => void;
beforeEach(() => {
	vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
	setVisibility("visible");
	stop = releaseWhenHidden();
});
afterEach(() => {
	stop();
	vi.useRealTimers();
});

describe("releaseWhenHidden", () => {
	it("#466: a hidden tab lets go of the database, and again after something has used it", async () => {
		show("hidden");
		await until(() => !db.isOpen());

		await setMeta("cursor", 7);
		expect(db.isOpen()).toBe(true);
		vi.advanceTimersByTime(RELEASE_MS);
		await until(() => !db.isOpen());
		expect(await getMeta("cursor")).toBe(7);
	});

	it("#466: a visible tab keeps the database open", async () => {
		show("hidden");
		show("visible");
		vi.advanceTimersByTime(5 * RELEASE_MS);
		await flushIo();
		expect(db.isOpen()).toBe(true);
	});

	it("#466: a tab that the browser suspends lets go at once", async () => {
		setVisibility("hidden");
		document.dispatchEvent(new Event("freeze"));
		await until(() => !db.isOpen());
	});

	it("#466: a transaction that is running when the tab lets go is saved in full", async () => {
		show("hidden");
		await db.transaction("rw", db.meta, async () => {
			await setMeta("cursor", 1);
			vi.advanceTimersByTime(RELEASE_MS);
			for (let i = 0; i < 5000 && db.isOpen(); i++) await getMeta("cursor");
			expect(db.isOpen()).toBe(false);
			await setMeta("epoch", "e");
		});
		expect(await getMeta("cursor")).toBe(1);
		expect(await getMeta("epoch")).toBe("e");
	});

	it("#466: a tab that is hidden while it upgrades the database finishes the upgrade", async () => {
		stop();
		db.close();
		await Dexie.delete(db.name);
		const old = new Dexie(db.name);
		old.version(4).stores({ outbox: "key", meta: "key" });
		await old.table("meta").put({ key: "cursor", value: 9 });
		old.close();

		db.close({ disableAutoOpen: false });
		const close = vi.spyOn(db, "close");
		const opened = db.open();
		await until(() => db.isOpen()); // from the start of the upgrade
		setVisibility("hidden");
		stop = releaseWhenHidden();
		document.dispatchEvent(new Event("freeze"));
		expect(close).not.toHaveBeenCalled();
		await opened;
		expect(db.verno).toBe(5);
		await until(() => !db.isOpen());
		expect(await getMeta("cursor")).toBe(9);
	});

	it("#466: a tab that is shown again while it lets go keeps the database open", async () => {
		const close = vi.spyOn(db, "close");
		show("hidden");
		vi.advanceTimersByTime(RELEASE_MS);
		show("visible");
		await longEnough();
		expect(db.isOpen()).toBe(true);
		expect(close).not.toHaveBeenCalled();
	});

	it("#466: a tab that is shown again works after the storage has failed once", async () => {
		show("hidden");
		await until(() => !db.isOpen());
		const failing = vi.spyOn(globalThis.indexedDB, "open").mockImplementationOnce(() => {
			throw new DOMException("Internal error opening backing store", "InvalidStateError");
		});
		show("visible");
		await until(() => failing.mock.calls.length > 0);
		await flushIo();
		await setMeta("cursor", 3);
		expect(await getMeta("cursor")).toBe(3);
		expect(db.hasFailed()).toBe(false);
	});

	it("#466: A-4: a hidden tab doesn't hide that the database couldn't be opened at the start", async () => {
		stop();
		db.close({ disableAutoOpen: false });
		vi.spyOn(globalThis.indexedDB, "open").mockImplementation(() => {
			throw new DOMException("Denied", "SecurityError");
		});
		setVisibility("hidden");
		stop = releaseWhenHidden();
		await expect(getMeta("cursor")).rejects.toThrow("Denied");
		vi.advanceTimersByTime(3 * RELEASE_MS);
		await longEnough();
		expect(db.hasFailed()).toBe(true);
	});

	it("#222: a tab that has let go still learns of a change in another tab", async () => {
		const owners: (string | null)[] = [];
		const stopWatching = watchDevice(
			(device) => owners.push(device.owner),
			(error) => expect.unreachable(String(error))
		);
		await until(() => owners.length > 0);
		show("hidden");
		vi.advanceTimersByTime(RELEASE_MS);
		await until(() => !db.isOpen());
		await setMeta("accountId", "someone", openTab());
		await until(() => owners.at(-1) === "someone");
		stopWatching();
	});
});
