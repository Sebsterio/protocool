import { errorMessage, useAlert } from "@/contexts/alert";
import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import type { EntryResume, OpenedCell, TransferKind, UndoStep } from "@/contexts/modal";
import { readAppearance } from "@/data/appearance";
import { shownGeneration } from "@/data/device";
import { readEntry, updateEntryParts, useEntryRead } from "@/data/entries";
import { isEmptyEntry, isSamePart, partsOf } from "@/data/entry-utils";
import type { EntryPart, EntryParts } from "@/data/entry-utils";
import { forgetUnsaved, keepUnsaved, newUnsavedKey } from "@/data/unsaved-edits";
import { holdEntry } from "@/sync/sync-service";
import type { EntryHold } from "@/sync/sync-service";
import type { EntryData, EntryLevel } from "@app/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import {
	abandonEdits,
	dropEdit,
	editPart,
	hasUnstored,
	openDraft,
	overwritePart,
	stopWaiting,
	valuesOf,
	withFound,
	withWritten,
} from "./entry-draft";
import type { EntryDraft } from "./entry-draft";
import { cleanNotes, deletedSummary, savedSummary, shortCellName } from "./entry-modal.utils";
import type { Row } from "./entry-modal.utils";

/** Typed text is stored this long after the last key (M-30). */
export const TYPING_MS = 1000;

/** What follows a save: nothing, closing the modal, or a pick (D-1). */
type Next = "stay" | "close" | TransferKind;

/** What the modal asks about before it goes on. */
interface Question {
	next: Next;
	/** What had the focus before the save, which can block it. */
	opener: Element | null;
	/** The level that was tapped, or null from None: it closes the modal (M-12). */
	level?: EntryLevel | null;
}
/** An edited part that holds another version than expected (M-24). */
export interface PartConflict extends Question {
	kind: "changed";
	/** A new one per question, so that each is announced. */
	id: number;
	part: Exclude<EntryPart, "level">;
	/** All parts that do, this one first. */
	conflicts: EntryPart[];
	version: EntryParts;
	isAgain: boolean;
}
/** The save on closing failed (M-30). */
export interface CloseFailure extends Question {
	kind: "failed";
	message: string;
}

interface EntryDraftOptions extends Commit {
	cell: OpenedCell;
	resume?: EntryResume;
	closeModal: () => void;
	/** What Custom's inputs would store now, which closing does (M-30). */
	typedLevel: RefObject<() => EntryLevel | null | undefined>;
}

let nextId = 0;

/**
 * The Entry modal's draft, which stores itself (M-30), one part at a time and over the entry as it is by then. The writes
 * and the looks at the database run one after the other, so whatever a look finds that this modal didn't write came from
 * elsewhere (M-24). `commit` blocks the modal, only for the save that closing waits for.
 */
export function useEntryDraft({
	cell,
	resume,
	closeModal,
	typedLevel,
	isPending,
	commit,
}: EntryDraftOptions) {
	const { date, target } = cell;
	const { startPicking, showToast, recordStep } = useModal();
	const { showAlert, clearAlert } = useAlert();
	const [draft, setDraft] = useState(() => openDraft(target, cell.entry, resume));
	const [question, setQuestion] = useState<PartConflict | CloseFailure | null>(null);
	// The same state, already before it renders: a save must find the last edit
	const latest = useRef(draft);
	const change = (next: EntryDraft) => {
		latest.current = next;
		setDraft(next);
	};
	const asked = useRef<PartConflict | CloseFailure | null>(null);
	const ask = (next: PartConflict | CloseFailure | null) => {
		asked.current = next;
		setQuestion(next);
	};
	const stamp = useRef(cell.stamp);
	// The edits belong to the data that this tab shows now, not to what it shows when the modal goes
	const [generation] = useState(() => shownGeneration());
	const [unsavedKey] = useState(newUnsavedKey);

	const queue = useRef<Promise<void>>(Promise.resolve());
	const enqueue = useCallback((task: () => Promise<void> | void): Promise<void> => {
		const run = queue.current.then(task);
		queue.current = run.catch(() => undefined); // for the caller to handle; the next task runs anyway
		return run;
	}, []);

	/** What a write under way will leave in the parts it writes. */
	const underWay = useRef<EntryParts | null>(null);
	/** Writes these parts as they are now. Returns those that hold another version than expected. */
	const write = async (parts: ReadonlySet<EntryPart>): Promise<EntryPart[]> => {
		const values = valuesOf(target, latest.current);
		const sent = Object.fromEntries([...parts].map((part) => [part, values[part]]));
		const { expected } = latest.current;
		underWay.current = { ...expected, ...sent };
		const result = await updateEntryParts(
			{ date, targetId: target.id },
			sent,
			expected,
			generation
		).finally(() => (underWay.current = null));
		stamp.current = result.after.stamp;
		change(withWritten(target, latest.current, sent, result));
		if (!latest.current.waiting.size) forgetUnsaved(unsavedKey);
		return result.conflicts;
	};

	// ----------------------------------------------------------------------------------------------------------------
	// While the modal is open

	/** Runs while typed text waits. */
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const stopTimer = () => {
		clearTimeout(timer.current);
		timer.current = undefined;
	};
	const failure = useRef<string | null>(null);
	/** Closing has begun: it stores everything itself. */
	const isClosing = useRef(false);

	/** A new attempt takes the last one's alert away, as `useCommit` does. */
	const clearFailure = () => {
		if (failure.current !== null) clearAlert(failure.current);
		failure.current = null;
	};

	/** Stores what waits. */
	const store = () => {
		stopTimer();
		void enqueue(async () => {
			const { waiting } = latest.current;
			if (!waiting.size || isClosing.current || asked.current) return;
			clearFailure();
			try {
				const conflicts = await write(waiting);
				// In the background nobody can answer: the edit waits until the user is back (M-24)
				if (!document.hidden && !isClosing.current)
					askAbout(conflicts, { next: "stay", opener: null });
			} catch (error) {
				failure.current = errorMessage(error);
				showAlert(failure.current);
			}
		});
	};

	/** `overwritten`: the user has just agreed to replace another version of this part. */
	const askAbout = (
		conflicts: EntryPart[],
		{ next, opener, level }: Question,
		overwritten?: EntryPart
	) => {
		const part = conflicts.find((p) => p !== "level");
		if (!part) return ask(null);
		ask({
			kind: "changed",
			id: nextId++,
			part,
			conflicts,
			version: latest.current.stored,
			isAgain: part === overwritten,
			next,
			level,
			opener: opener ?? document.activeElement,
		});
	};

	/** `isTyped`: more will probably follow. */
	const edit = (part: EntryPart, value: Parameters<typeof editPart>[2], isTyped: boolean) => {
		change(editPart(latest.current, part, value));
		stopTimer();
		if (isTyped) timer.current = setTimeout(store, TYPING_MS);
		else store();
	};

	// What changes elsewhere. The live query only says that something did: it can be late, or about our own write
	const found = useEntryRead(date, target.id);
	useEffect(() => {
		if (!found) return;
		const look = async () => {
			if (found.stamp?.hlc === stamp.current?.hlc) return;
			const read = await readEntry(date, target.id);
			if (read.stamp?.hlc === stamp.current?.hlc) return;
			stamp.current = read.stamp;
			const next = withFound(target, latest.current, partsOf(read.entry));
			latest.current = next;
			setDraft(next);
		};
		enqueue(look).catch(() => undefined); // the next save reads it too, and says what is wrong
	}, [found, date, target, enqueue]);

	// ----------------------------------------------------------------------------------------------------------------
	// Closing

	const isFinished = useRef(false);

	/** All edits since the modal opened, for Undo, or null when nothing has changed (M-28). */
	const stepOf = ({ stored, baseline }: EntryDraft): UndoStep | null => {
		const hasChanged = (["details", "level", "notes"] as const).some(
			(part) => !isSamePart(part, stored, baseline)
		);
		if (!hasChanged) return null;
		const where = { date, targetId: target.id };
		const before = entryOf(where, baseline);
		const isSaved = !isEmptyEntry(entryOf(where, stored));
		return {
			...where,
			text: isSaved ? savedSummary(target, date) : deletedSummary(target, before),
			undo: [{ ...where, entry: isEmptyEntry(before) ? null : before, stamp: stamp.current }],
			undone: shortCellName(target, date),
			isSaved,
		};
	};

	/** Closes the modal, and starts the pick or makes the edits the last step, with a toast unless it is turned off (M-28). */
	const finish = (next: Next) => {
		isFinished.current = true;
		const { stored, baseline } = latest.current;
		const where = { date, targetId: target.id };
		const step = stepOf(latest.current);
		closeModal();
		if (
			next !== "stay" &&
			next !== "close" &&
			!isEmptyEntry(entryOf(where, stored)) &&
			startPicking
		) {
			// Or Ctrl+Z would take back an older step, in another cell
			if (step) recordStep(step);
			return startPicking(next, where, { stored, baseline });
		}
		if (!step) return;
		if (step.isSaved && !readAppearance().savedToast) recordStep(step);
		else showToast(step);
	};

	/** The modal is no longer on screen: another page is. */
	const isGone = useRef(false);
	/** Then nobody is asked about a part that changed elsewhere: Ctrl+Z takes back only what was stored (M-28, M-33). */
	const recordStored = () => {
		const step = stepOf(abandonEdits(latest.current));
		if (step) recordStep(step);
	};

	/** Stores every edit, and asks when it can't. `typed`: the level typed in Custom's inputs. */
	const saveAndFinish = async (
		origin: Question,
		{ overwritten, typed }: { overwritten?: EntryPart; typed?: EntryLevel | null } = {}
	) => {
		isClosing.current = true;
		try {
			await enqueue(async () => {
				clearFailure();
				// Every edited part, also one that was stored: it may have changed elsewhere just now
				const before = latest.current;
				// Not in the draft unless it is stored, so that a failure leaves it in the inputs, to change or to try again (M-15)
				if (typed !== undefined) latest.current = editPart(before, "level", { level: typed });
				const conflicts = await write(latest.current.edited).catch((error: unknown) => {
					latest.current = before;
					throw error;
				});
				if (conflicts.length && isGone.current) return recordStored();
				if (conflicts.length) return askAbout(conflicts, origin, overwritten);
				ask(null);
				finish(origin.next);
			});
		} catch (error) {
			if (isGone.current) return showAlert(errorMessage(error)); // nobody is there to ask
			const { next, opener, level } = origin;
			ask({ kind: "failed", next, opener, level, message: errorMessage(error) });
		} finally {
			isClosing.current = false;
		}
	};

	const begin = (origin: Question) => {
		const { level, next } = origin;
		const typed = level === undefined ? typedLevel.current() : undefined;
		if (level !== undefined) change(editPart(latest.current, "level", { level }));
		stopTimer();
		if (!latest.current.edited.size && typed === undefined) return finish(next);
		void commit(() => saveAndFinish(origin, { typed }));
	};
	/** Closes the modal once everything is stored (M-20, M-30). `level` was just tapped, or null from None. */
	const close = (next: Next = "close", level?: EntryLevel | null) =>
		// The focus before the save: it disables the modal, and the control loses it
		begin({ next, level, opener: document.activeElement });

	const answer = (conflict: PartConflict, isOverwriting: boolean) => {
		const { part, version } = conflict;
		change(
			isOverwriting
				? overwritePart(latest.current, part, version)
				: dropEdit(target, latest.current, part)
		);
		const overwritten = isOverwriting ? part : undefined;
		if (conflict.next !== "stay")
			return void commit(() => saveAndFinish(conflict, { overwritten }));
		void commit(() =>
			enqueue(async () => {
				const { waiting } = latest.current;
				askAbout(waiting.size ? await write(waiting) : [], conflict, overwritten);
			})
		);
	};

	// ----------------------------------------------------------------------------------------------------------------
	// The app goes to the background, or the modal goes without being closed (such as with another page). The effect uses the
	// functions of the last render
	const actions = useRef({ store, keep: () => {}, storeRest: () => {} });
	useEffect(() => {
		actions.current = {
			store,
			keep: () => {
				const { waiting, expected } = latest.current;
				if (isFinished.current || !waiting.size || !generation) return;
				const values = valuesOf(target, latest.current);
				const edits = Object.fromEntries([...waiting].map((part) => [part, values[part]]));
				keepUnsaved(unsavedKey, {
					date,
					targetId: target.id,
					generation,
					at: Date.now(),
					seen: stamp.current?.hlc,
					edits,
					expected: underWay.current ? [expected, underWay.current] : [expected],
				});
			},
			storeRest: () => {
				stopTimer();
				if (isFinished.current || isClosing.current) return;
				const level = typedLevel.current();
				if (level !== undefined) latest.current = editPart(latest.current, "level", { level });
				if (!latest.current.edited.size) return;
				// Nobody is there to ask: an edit that another version would need an answer for is lost (A-22)
				enqueue(async () => {
					await write(latest.current.edited);
					recordStored();
				}).catch((error: unknown) => showAlert(errorMessage(error)));
			},
		};
	});

	const hold = useRef<EntryHold | null>(null);
	useEffect(() => {
		const entryHold = holdEntry(date, target.id);
		hold.current = entryHold;
		isGone.current = false;
		const onVisibility = () => {
			actions.current.store();
			// After the save, so that it is sent too (M-29)
			if (document.hidden) void enqueue(entryHold.release);
		};
		const onPageHide = () => {
			actions.current.keep(); // a page that is closed or reloaded ends before the database has stored it (#437)
			actions.current.store();
		};
		// Back from the browser's cache of pages: the modal has its edits, and goes on storing them itself
		const onPageShow = () => forgetUnsaved(unsavedKey);
		document.addEventListener("visibilitychange", onVisibility);
		window.addEventListener("pagehide", onPageHide);
		window.addEventListener("pageshow", onPageShow);
		return () => {
			document.removeEventListener("visibilitychange", onVisibility);
			window.removeEventListener("pagehide", onPageHide);
			window.removeEventListener("pageshow", onPageShow);
			isGone.current = true;
			actions.current.storeRest();
			void enqueue(entryHold.release);
		};
	}, [date, target.id, enqueue, unsavedKey]);

	return {
		draft,
		isStored: draft.hasStored && !hasUnstored(target, draft),
		setNotes: (text: string) => edit("notes", { notes: cleanNotes(text) }, true),
		setRows: (update: (rows: Row[]) => Row[], isTyped: boolean) =>
			edit("details", { rows: update(latest.current.rows) }, isTyped),
		/** Custom's button (M-15). A tap on a level closes the modal instead. */
		setLevel: (level: EntryLevel | null) => edit("level", { level }, false),
		/** The user has left a field. A save that failed isn't tried again before the next edit. */
		leaveField: () => {
			if (timer.current !== undefined) store();
		},
		touch: () => hold.current?.touch(),
		close,
		question,
		isPending,
		overwrite: (conflict: PartConflict) => answer(conflict, true),
		takeNewer: (conflict: PartConflict) => answer(conflict, false),
		/** Back to the modal with its edits. */
		cancelQuestion: () => {
			ask(null);
			if (question?.kind !== "changed") return; // after a failure, the next edit tries again
			change(stopWaiting(latest.current, question.conflicts));
			store(); // another part, whose time came while the warning was open
		},
		retryClosing: (failed: CloseFailure) => begin(failed),
		closeAnyway: () => {
			ask(null);
			change(abandonEdits(latest.current));
			finish("close");
		},
	};
}

const entryOf = (where: { date: string; targetId: string }, parts: EntryParts): EntryData => {
	const { notes, ...rest } = parts;
	return { ...where, ...rest, ...(notes ? { notes } : {}) };
};
