// The sync service (ADR 0020, 0022): runs outside React, talks to POST /api/sync, and reads and writes the device's
// data through `data/` (ADR 0034).
//
// One sync = push the outbox in batches, then pull until `more` is false. The first sync of a guest's data in an account
// pulls everything before that (`data/guest-data.ts`). Triggers: start, the `online` event, a
// debounce after a local write, the return to the page, and an interval. While the page is hidden, the interval and the
// `online` event start one only with unsent changes, which are also sent at once when it is hidden (#303). It never
// runs in guest mode, and only for the account whose data the device holds (`meta.accountId` must equal the session's
// user id: signed in is not enough, a different user's session must never push or pull into another account's data). It
// never runs twice at once: a request made during a sync queues exactly one more run.
import { keepSession } from "@/api/auth.ts";
import { call, isApiError } from "@/api/call.ts";
import { readDevice } from "@/data/device.ts";
import type { Device } from "@/data/device.ts";
import { resetDevice, resetGuestDevice } from "@/data/empty-tables.ts";
import type { ClearResult } from "@/data/empty-tables.ts";
import { isJoining } from "@/data/guest-data.ts";
import { getMode, getPosition, hasUnsent, usePendingCount, useRejectedCount } from "@/data/meta.ts";
import type { Unsent } from "@/data/meta.ts";
import {
	AccountChanged,
	ServerRestored,
	applyResponse,
	clearRejectedMarks,
	markRejected,
	pendingChanges,
	setAfterWrite,
} from "@/data/sync-store.ts";
import { SYNC_LIMITS, sync } from "@app/shared";
import type { Change, PulledChange } from "@app/shared";
import { useSyncExternalStore } from "react";

import { heldEntries, lockEntry } from "./entry-locks.ts";

export type SyncStatus = "idle" | "syncing" | "error";

export interface SyncOptions {
	/** The id of the signed-in user, or null. Asked at every trigger, so a sign-in after the start needs no restart. */
	userId: () => string | null;
	/** Called once when the server answers 401 (the session ended) or 409 (it is another account's by now, #222). */
	onUnauthorized?: () => void;
	/** Wait after the last write before syncing. */
	debounceMs?: number;
	intervalMs?: number;
	/** A request that takes longer is aborted and counts as a network error. */
	requestTimeoutMs?: number;
}

// --- Status for the UI ---------------------------------------------------------------------------------------------

interface Progress {
	status: SyncStatus;
	/** The last run that ended had failed. Unlike the status, this stays while the next one runs. */
	hasFailed: boolean;
	/** A 401 or a 409 stopped the automatic triggers (they would only fail again). An explicit `syncNow` clears it. */
	isStopped: boolean;
}

let progress: Progress = { status: "idle", hasFailed: false, isStopped: false };
const listeners = new Set<() => void>();
function setProgress(next: Partial<Progress>) {
	const { status, hasFailed, isStopped } = { ...progress, ...next };
	if (
		status === progress.status &&
		hasFailed === progress.hasFailed &&
		isStopped === progress.isStopped
	)
		return;
	progress = { status, hasFailed, isStopped };
	listeners.forEach((listener) => listener());
}

export const getSyncStatus = (): SyncStatus => progress.status;

/** How the sync is doing, the number of unsent changes and the number of records the server refused. */
export function useSyncStatus() {
	const pending = usePendingCount();
	const rejected = useRejectedCount();
	const current = useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		() => progress
	);
	return {
		...current,
		/** The counts below are read; until then they are 0. */
		isLoaded: pending !== undefined && rejected !== undefined,
		pending: pending ?? 0,
		/** Changes the server refused: kept on the device, counted in `pending`, not sent. */
		rejected: rejected ?? 0,
	};
}

// --- Triggers ------------------------------------------------------------------------------------------------------

type Config = Required<Omit<SyncOptions, "onUnauthorized">> & Pick<SyncOptions, "onUnauthorized">;

let config: Config | null = null;
/** Resolves when the refused marks of the latest start are cleared; every run waits for it. */
let ready: Promise<void> = Promise.resolve();
/** Set while the device's data is being cleared: no run starts (see `pauseSync`). */
let paused = false;
let running: Promise<void> | null = null;
let queued: Promise<void> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;

/** Starts the service and runs a sync at once. Returns `stop`, which removes every trigger. */
export function startSync(options: SyncOptions): () => void {
	const started: Config = {
		debounceMs: 2000,
		intervalMs: 60_000,
		requestTimeoutMs: 30_000,
		...options,
	};
	config = started;
	setAfterWrite(scheduleSync);
	// Once per start every refused change gets another try (a fixed client or server); the server marks it again if it
	// still refuses it.
	ready = clearRejectedMarks().catch(() => undefined);
	setProgress({ isStopped: false });
	const automatic = () => {
		if (config === started && !progress.isStopped) void request();
	};
	// Nobody looks at a hidden page, so what other devices did can wait until the user comes back
	const automaticUnlessIdle = () => {
		if (!isHidden()) return automatic();
		// A database that can't be read has nothing to send
		void hasUnsent().then(
			(unsent) => {
				if (!unsent) return;
				clearTimeout(debounceTimer); // this run sends what that one would
				automatic();
			},
			() => undefined
		);
	};
	window.addEventListener("online", automaticUnlessIdle);
	document.addEventListener("visibilitychange", automaticUnlessIdle);
	const interval = setInterval(automaticUnlessIdle, started.intervalMs);
	automatic();
	return () => {
		window.removeEventListener("online", automaticUnlessIdle);
		document.removeEventListener("visibilitychange", automaticUnlessIdle);
		clearInterval(interval);
		clearTimeout(debounceTimer);
		if (config === started) config = null;
	};
}

const isHidden = () => document.visibilityState === "hidden";

/**
 * The data layer calls this after every local write; the sync starts `debounceMs` after the last call. On a hidden page
 * it starts at once, because the browser may stop the page before that (a draft is saved when the page is hidden).
 */
function scheduleSync() {
	const scheduled = config;
	if (!scheduled) return;
	clearTimeout(debounceTimer);
	debounceTimer = setTimeout(
		() => {
			if (config === scheduled && !progress.isStopped) void request();
		},
		isHidden() ? 0 : scheduled.debounceMs
	);
}

/** Set for the next run: it also sends the entries that are held back. */
let isHoldIgnored = false;

/**
 * Runs one sync now (or queues one behind the running one). Never rejects; failures set the status. `withHeld`: also send
 * the entries that are being edited (M-29), before a logout that would lose them.
 */
export function syncNow({ withHeld = false } = {}): Promise<void> {
	if (!config) return Promise.resolve();
	if (withHeld) isHoldIgnored = true;
	setProgress({ isStopped: false });
	return request();
}

/** An open entry is sent once the user has left it alone for this long (M-29). */
export const HOLD_IDLE_MS = 30_000;

export interface EntryHold {
	/** The user does something with the entry: the time starts again, and so does a hold that had ended. */
	touch: () => void;
	/** Ends the hold, and starts a sync. */
	release: () => void;
}

/** Holds back the changes of the cell's entry while the user edits it (M-29). Everything else syncs as usual. */
export function holdEntry(date: string, targetId: string): EntryHold {
	let unlock: (() => Promise<void>) | null = null;
	let idle: ReturnType<typeof setTimeout> | undefined;
	const release = () => {
		clearTimeout(idle);
		const ended = unlock?.();
		unlock = null;
		void ended?.then(() => {
			if (!config || progress.isStopped) return;
			clearTimeout(debounceTimer); // this run sends what that one would
			void request();
		});
	};
	const touch = () => {
		clearTimeout(idle);
		idle = setTimeout(release, HOLD_IDLE_MS);
		unlock ??= lockEntry(`${date}:${targetId}`);
	};
	touch();
	return { touch, release };
}

/**
 * Stops new runs and waits for the running one (and the one queued behind it) to finish; `resumeSync` lets runs start
 * again. To clear the device's data, call `clearLocalData` or `leaveGuestMode`, which do both.
 */
export async function pauseSync(): Promise<void> {
	paused = true;
	clearTimeout(debounceTimer);
	while (running || queued) await (queued ?? running)?.catch(() => undefined);
}

export function resumeSync() {
	paused = false;
}

/**
 * Logout, account deletion and another user's sign-in: empties the device and writes the starter protocol again, if it
 * still holds this data and no unsent change beyond the `agreed` ones (`resetDevice`). Only `sync/` clears the device
 * (ADR 0034): it stops the triggers and waits for a sync in flight first. Leaving guest mode has its own function below.
 */
export async function clearLocalData(device: Device, agreed: Unsent | "all"): Promise<ClearResult> {
	await pauseSync();
	try {
		return await resetDevice(device, agreed);
	} finally {
		resumeSync();
	}
}

/** Leave guest mode (A-9): as `clearLocalData`, but only in guest mode; it throws when it deletes nothing. */
export async function leaveGuestMode(device: Device): Promise<void> {
	await pauseSync();
	try {
		await resetGuestDevice(device);
	} finally {
		resumeSync();
	}
}

function request(): Promise<void> {
	if (paused) return Promise.resolve();
	if (!running) {
		const run: Promise<void> = runOnce()
			.catch(() => setProgress({ status: "error", hasFailed: true }))
			.finally(() => {
				if (running === run) running = null;
			});
		running = run;
		return run;
	}
	// Everything requested during a run shares one more run, which starts when this one has finished.
	queued ??= running.then(() => {
		queued = null;
		return request();
	});
	return queued;
}

async function runOnce() {
	const withHeld = isHoldIgnored;
	isHoldIgnored = false;
	await ready;
	const current = config;
	const userId = current?.userId();
	if (!current || !userId || (await getMode()) === "guest") return;
	// Only the account whose data this device holds
	const device = await readDevice();
	if (device.owner !== userId) return;
	setProgress({ status: "syncing" });
	const run: Run = {
		device,
		accountId: userId,
		userId: current.userId,
		signal: () => AbortSignal.timeout(current.requestTimeoutMs),
	};
	try {
		const isDone = await pushAndPull(run, withHeld);
		setProgress(isDone ? { status: "idle", hasFailed: false } : { status: "idle" });
		void keepSession();
	} catch (error) {
		if (error instanceof AccountChanged) {
			setProgress({ status: "idle" });
		} else if (isApiError(error) && (error.status === 401 || error.status === 409)) {
			setProgress({ status: "idle", isStopped: true });
			current.onUnauthorized?.();
		} else {
			// Network error or a 5xx: everything unsent stays in the outbox; the next trigger tries again.
			setProgress({ status: "error", hasFailed: true });
		}
	}
}

/** How often one run starts over. Once is enough, unless the server is restored again meanwhile. */
const MAX_RESTARTS = 2;

/** Returns false when the first sync has to wait (`pullAll`). */
async function pushAndPull(run: Run, withHeld: boolean, restarts = 0): Promise<boolean> {
	try {
		if ((await isJoining()) && !(await pullAll(run, withHeld))) return false;
		await push(run, withHeld ? new Set() : await heldEntries());
		await pull(run);
		return true;
	} catch (error) {
		if (!(error instanceof ServerRestored) || restarts >= MAX_RESTARTS) throw error;
		return pushAndPull(run, withHeld, restarts + 1);
	}
}

// --- Push ----------------------------------------------------------------------------------------------------------

const byteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * Splits changes into requests of at most `pushMaxChanges` changes and under `pushMaxBytes` serialized bytes. A change
 * that is too big alone goes in a request of its own. Sizes are counted for a request with this cursor.
 */
function batch(changes: Change[], cursor: number): Change[][] {
	const envelope = byteLength({ cursor, changes: [] });
	const batches: Change[][] = [];
	let current: Change[] = [];
	let bytes = envelope;
	for (const change of changes) {
		const added = byteLength(change) + (current.length > 0 ? 1 : 0); // the comma between changes
		const full =
			current.length >= SYNC_LIMITS.pushMaxChanges || bytes + added >= SYNC_LIMITS.pushMaxBytes;
		if (current.length > 0 && full) {
			batches.push(current);
			current = [];
			bytes = envelope;
		}
		bytes += byteLength(change) + (current.length > 0 ? 1 : 0);
		current.push(change);
	}
	if (current.length > 0) batches.push(current);
	return batches;
}

/** What one run knows: the data and the account it syncs for, and a fresh timeout for each request. */
interface Run {
	device: Device;
	accountId: string;
	/** Asked before every request: the session may have changed during the run. */
	userId: () => string | null;
	signal: () => AbortSignal;
}

async function push(run: Run, held: ReadonlySet<string>) {
	const changes = await pendingChanges(run.device, held);
	for (const changesOfRequest of batch(changes, (await getPosition()).cursor))
		await send(run, changesOfRequest);
}

/**
 * The indexes of the changes a validation failure names (`changes.3.data.name`), ignoring any outside this batch. Only
 * a 400 with code `bad_request` counts; any other 400 (a proxy's, a different error) names nothing.
 */
function namedChanges(error: unknown, count: number): Set<number> {
	const found = new Set<number>();
	if (!isApiError(error) || error.status !== 400 || error.body?.error?.code !== "bad_request")
		return found;
	for (const path of error.body.error.fields ?? []) {
		const index = /(?:^|\.)changes\.(\d+)(?:\.|$)/.exec(path)?.[1];
		if (index !== undefined && Number(index) < count) found.add(Number(index));
	}
	return found;
}

/**
 * Stops the run when the account changed since it started (here, or in another tab). The session cookie can change before
 * either of these does, so each request also names its account, and the server refuses another one's session (#222).
 */
async function assertAccount(run: Run) {
	const { generation, owner } = await readDevice();
	const isSame = generation === run.device.generation && owner === run.device.owner;
	if (run.userId() !== run.accountId || !isSame) throw new AccountChanged();
}

/**
 * One push request. A 400 that names changes means the server refused those records: they are marked `rejected` (they
 * stay on the device and unsent) and the rest of the batch is sent again, so one invalid record can't stop the others.
 * Any other failure, including a 400 that names nothing, is treated like a network error: everything stays queued and
 * the next trigger tries again.
 */
async function send(run: Run, changes: Change[]): Promise<void> {
	if (changes.length === 0) return;
	await assertAccount(run);
	try {
		const position = await getPosition();
		const response = await call(sync, {
			account: run.accountId,
			body: { cursor: position.cursor, changes },
			signal: run.signal(),
		});
		// Accepted and ignored changes are both done. The response also carries the pull for this cursor.
		const answered = [...response.accepted, ...response.ignored];
		await applyResponse(run.device, response, answered, position);
	} catch (error) {
		const named = namedChanges(error, changes.length);
		if (named.size === 0) throw error;
		await markRejected(changes.filter((_, i) => named.has(i)));
		return send(
			run,
			changes.filter((_, i) => !named.has(i))
		);
	}
}

// --- Pull ----------------------------------------------------------------------------------------------------------

/**
 * The first sync of a guest's data: gets everything the account has, and stores it in one go. Whatever stops it, the next
 * run starts it over. Returns false when it has to wait: this can move entries to another target, and not the one that the
 * user is editing (M-29). The end of that hold starts the next run.
 */
async function pullAll(run: Run, withHeld: boolean): Promise<boolean> {
	const isWaiting = async () => !withHeld && (await heldEntries()).size > 0;
	if (await isWaiting()) return false;
	const position = await getPosition();
	const changes: PulledChange[] = [];
	let cursor = 0;
	let epoch: string | undefined;
	for (;;) {
		await assertAccount(run);
		const response = await call(sync, {
			account: run.accountId,
			body: { cursor, changes: [] },
			signal: run.signal(),
		});
		// Restored between two pages: their revisions don't belong together
		if (cursor > 0 && response.epoch !== epoch) throw new ServerRestored();
		epoch = response.epoch;
		changes.push(...response.changes);
		cursor = response.cursor;
		// Another tab may have done it meanwhile
		if (!(await isJoining())) return true;
		if (response.more) continue;
		if (await isWaiting()) return false;
		await applyResponse(run.device, { ...response, changes }, [], position);
		return true;
	}
}

async function pull(run: Run) {
	for (;;) {
		await assertAccount(run);
		const position = await getPosition();
		const response = await call(sync, {
			account: run.accountId,
			body: { cursor: position.cursor, changes: [] },
			signal: run.signal(),
		});
		await applyResponse(run.device, response, [], position);
		if (!response.more) return;
	}
}
