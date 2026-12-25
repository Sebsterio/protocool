// A hidden tab lets go of the database, so that one a phone has suspended can't keep a new version from upgrading it (A-17).
import { db } from "@/data/db.ts";
import { watchDevice } from "@/data/device.ts";
import { getMeta, setMeta } from "@/data/meta.ts";
import { RELEASE_MS, releaseWhenHidden } from "@/data/release.ts";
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
	it("A-17: a hidden tab lets go of the database, and again after something has used it", async () => {
		show("hidden");
		vi.advanceTimersByTime(RELEASE_MS);
		await until(() => !db.isOpen());

		await setMeta("cursor", 7);
		expect(db.isOpen()).toBe(true);
		vi.advanceTimersByTime(RELEASE_MS);
		await until(() => !db.isOpen());
		expect(await getMeta("cursor")).toBe(7);
	});

	it("A-17: a visible tab keeps the database open", async () => {
		show("hidden");
		show("visible");
		vi.advanceTimersByTime(5 * RELEASE_MS);
		await flushIo();
		expect(db.isOpen()).toBe(true);
	});

	it("A-17: a tab that the browser suspends lets go at once", async () => {
		setVisibility("hidden");
		document.dispatchEvent(new Event("freeze"));
		await until(() => !db.isOpen());
	});

	it("A-17: a transaction that is running when the tab lets go is saved in full", async () => {
		show("hidden");
		await db.transaction("rw", db.meta, async () => {
			await setMeta("cursor", 1);
			vi.advanceTimersByTime(RELEASE_MS);
			for (let i = 0; i < 20; i++) await getMeta("cursor");
			expect(db.isOpen()).toBe(false);
			await setMeta("epoch", "e");
		});
		expect(await getMeta("cursor")).toBe(1);
		expect(await getMeta("epoch")).toBe("e");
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
