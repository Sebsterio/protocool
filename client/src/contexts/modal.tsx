// The modal (the menus that open over a page) and the toast that follows a Delete (M-17) or a copy that skipped
// values (D-6) in the Entry modal. Replaces the Redux `modal` slice. None of this state is persisted. Duplicate's pick
// mode belongs to the Tracker (`useDuplicate`).
import { readCell, restoreEntry } from "@/data/entries";
import type { CellRead, EntryRead, EntryStamp } from "@/data/entries";
import type { EntryCopy } from "@/data/entry-utils";
import type { EntryData, PublicProtocol } from "@app/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { errorMessage, useAlert, useCommit } from "./alert";

/** A tracker cell: what it is, never what it seemed to hold when it was drawn (ADR 0034). */
export interface CellRef {
	/** Local date, `YYYY-MM-DD`. */
	date: string;
	targetId: string;
}

/**
 * A cell with what the read at its click found, which decided what opened. The Entry modal keeps working from this: its
 * saves compare the stamp (M-24), and it needs the target even when no protocol holds it any more (ADR 0032).
 */
export interface OpenedCell extends CellRef, CellRead {}

/**
 * Duplicate's source, with its entry as just saved and that save's stamp (D-5). The source's modal returns with them, so
 * its next save doesn't take this one for a change from elsewhere (M-24).
 */
export interface SourceCell extends OpenedCell {
	entry: EntryData;
	stamp: EntryStamp;
}

export type StartPicking = (source: SourceCell) => void;

/** In place of a target id: Add target's blank target, which only its editor holds until Save (P-17). */
export const NEW_TARGET = "new";

interface EntryMenu {
	mode: "entry";
	cell: OpenedCell;
	/** Duplicate: the copy to start from, instead of the cell's own entry, and the values it skipped (D-2, D-6). */
	draft?: EntryCopy;
}
interface TargetMenu {
	mode: "protocol-target";
	protocolId: string;
	/** A target of the protocol, or `NEW_TARGET`. */
	targetId: string;
}
interface PreviewMenu {
	mode: "protocol";
	/** A library protocol: it can't change, and may not be saved on the device. */
	protocol: PublicProtocol;
}
/** What the dialog holds while it is open. */
export type Menu = EntryMenu | TargetMenu | PreviewMenu;
/** The menus that a page opens itself; the Entry modal opens through `openCell` and `openEntry`. */
export type PageMenu = TargetMenu | PreviewMenu;

/**
 * The cell just clicked, while it is read; a new object per click, so it also identifies the read. Only a closed modal
 * has it: elsewhere, its result would replace what is open there.
 */
interface Opening extends CellRef {
	/** Takes the cell instead of the Entry modal. */
	onRead?: (cell: OpenedCell) => void;
}
interface Closed {
	mode: "closed";
	opening: Opening | null;
}
export type ModalView = Closed | Menu;

/**
 * The toast about what a write did to a cell: a Delete, with what was deleted (M-17), or a copy's Save, with the values
 * that the copy skipped (D-6). One shows at a time.
 */
export interface Toast extends CellRef {
	text: string;
	/**
	 * What Undo puts back (null empties the cell), and the stamp of the write it takes back, which it expects to find.
	 * Without it the toast has no Undo: that Save wrote nothing.
	 */
	undo?: { entry: EntryData | null; stamp: EntryStamp };
	/** Undo found something newer than that write and wrote nothing: the toast says so. */
	isOvertaken?: boolean;
}

/** A cell that an Undo has just written, with what it holds since. A new object per Undo. */
export interface UndoneCell extends CellRef, EntryRead {}

interface ModalState {
	view: ModalView;
	toast: Toast | null;
	/** The last Undo's, for Duplicate, which may hold that cell as it was before (#250). */
	undone: UndoneCell | null;
}

interface ModalValue extends ModalState {
	/** Undo is writing: the toast stays, blocked, until that has committed (M-17). */
	isUndoing: boolean;
	openModal: (menu: PageMenu) => void;
	/**
	 * A click on a tracker cell; ignored once the modal is open. Reads the cell, then opens the Entry modal on it, or hands
	 * it to `onRead` (Duplicate's destination). A failed read shows the alert and changes nothing else. Also ignored on the
	 * cell that Undo is restoring: opening it ends the toast, and if the write then failed, what it restores would be lost.
	 */
	openCell: (cell: CellRef, onRead?: (cell: OpenedCell) => void) => void;
	/** Forgets a cell that is still being read. */
	cancelOpening: () => void;
	/** Closes the modal. The toast stays. */
	closeModal: () => void;
	/**
	 * Opens the Entry modal on a cell that has been read; with `draft`, on the copy of Duplicate's source (D-2). A
	 * click on a cell goes through `openCell`.
	 */
	openEntry: (cell: OpenedCell, draft?: EntryCopy) => void;
	/** Starts Duplicate's pick mode in the Tracker on screen (D-1); null on the other pages. */
	startPicking: StartPicking | null;
	/** For the Tracker, which owns the pick mode: sets `startPicking` while it is on screen. */
	setStartPicking: (start: StartPicking | null) => void;
	showToast: (toast: Toast) => void;
	/** Ends this toast; does nothing once another one has replaced it, whose Undo is the only way back for its entry. */
	dismissToast: (toast: Toast) => void;
	/**
	 * Puts back what the cell held before the toast's write, then ends the toast. When something newer has replaced that
	 * write, it writes nothing, and the toast says so (M-17, D-6). A failure shows the alert, and the toast stays.
	 */
	undoToast: (toast: Toast) => void;
}

const CLOSED: Closed = { mode: "closed", opening: null };
const ModalContext = createContext<ModalValue | null>(null);

// Whether the toast is about this cell
const isCellOf = (toast: Toast | null, cell: CellRef) =>
	toast?.date === cell.date && toast.targetId === cell.targetId;

// Opening the Entry modal on the cell that the toast could restore ends the toast: Undo would otherwise overwrite what
// the user writes there next (M-17)
const toastAfterOpening = (toast: Toast | null, cell: CellRef) =>
	isCellOf(toast, cell) ? null : toast;

const openingOf = (view: ModalView) => (view.mode === "closed" ? view.opening : null);
const withOpening = (s: ModalState, opening: Opening | null): ModalState =>
	s.view.mode === "closed" ? { ...s, view: { ...s.view, opening } } : s;

const showEntry = (s: ModalState, cell: OpenedCell, draft?: EntryCopy): ModalState => ({
	...s,
	view: { mode: "entry", cell, draft },
	toast: toastAfterOpening(s.toast, cell),
});

export function ModalProvider({ children }: { children: ReactNode }) {
	const [state, setState] = useState<ModalState>({ view: CLOSED, toast: null, undone: null });
	const [startPicking, setStart] = useState<StartPicking | null>(null);
	const opening = openingOf(state.view);
	const { showAlert } = useAlert();
	const { isPending: isUndoing, commit: commitUndo } = useCommit();

	// Reads the clicked cell. Only the read of the current `opening` counts: another click replaces it, and whatever opens
	// or closes the modal clears it, so a late result does nothing. The updaters check it too (and `onRead` checks its own
	// state), for a result that arrives between such a transition and this effect's cleanup.
	useEffect(() => {
		if (!opening) return;
		let current = true;
		readCell(opening.date, opening.targetId).then(
			(read) => {
				if (!current) return;
				const { date, targetId, onRead } = opening;
				const cell = { date, targetId, ...read };
				setState((s) => {
					if (openingOf(s.view) !== opening) return s;
					return onRead ? withOpening(s, null) : showEntry(s, cell);
				});
				onRead?.(cell);
			},
			(error: unknown) => {
				if (!current) return;
				showAlert(errorMessage(error));
				setState((s) => (openingOf(s.view) === opening ? withOpening(s, null) : s));
			}
		);
		return () => {
			current = false;
		};
	}, [opening, showAlert]);

	// The click may come after a result was applied but before it rendered, when the grid can still be clicked. The
	// modal is then already open, and the click is dropped like one on the page behind it.
	const openCell = useCallback(
		({ date, targetId }: CellRef, onRead?: (cell: OpenedCell) => void) =>
			setState((s) =>
				isUndoing && isCellOf(s.toast, { date, targetId })
					? s
					: withOpening(s, { date, targetId, onRead })
			),
		[isUndoing]
	);
	const cancelOpening = useCallback(
		() => setState((s) => (openingOf(s.view) ? withOpening(s, null) : s)),
		[]
	);

	const openModal = useCallback((menu: PageMenu) => setState((s) => ({ ...s, view: menu })), []);
	const closeModal = useCallback(() => setState((s) => ({ ...s, view: CLOSED })), []);
	const openEntry = useCallback(
		(cell: OpenedCell, draft?: EntryCopy) => setState((s) => showEntry(s, cell, draft)),
		[]
	);
	// Wrapped, because React would call a bare function to get the state
	const setStartPicking = useCallback((start: StartPicking | null) => setStart(() => start), []);
	const showToast = useCallback((toast: Toast) => setState((s) => ({ ...s, toast })), []);
	// Only this toast: its timer can still fire between a later toast appearing and React's cleanup of this one
	const dismissToast = useCallback(
		(toast: Toast) => setState((s) => (s.toast === toast ? { ...s, toast: null } : s)),
		[]
	);
	// A new write with a new stamp, which wins like any later one (ADR 0032), but only over the toast's own write
	const undoToast = useCallback(
		(toast: Toast) =>
			void commitUndo(async () => {
				const { date, targetId, undo } = toast;
				if (!undo) return;
				const result = await restoreEntry(date, targetId, undo.entry, undo.stamp);
				if (result.status === "written") {
					const cell = { date, targetId, entry: undo.entry ?? undefined, stamp: result.stamp };
					setState((s) => ({ ...s, undone: cell }));
				}
				if (result.status !== "changed") return dismissToast(toast);
				setState((s) => (s.toast === toast ? { ...s, toast: { ...toast, isOvertaken: true } } : s));
			}),
		[commitUndo, dismissToast]
	);

	const value = useMemo(
		() => ({
			...state,
			// Already while the cell is read: an Undo there would make the result stale. A failed read brings the toast back.
			toast: opening ? toastAfterOpening(state.toast, opening) : state.toast,
			isUndoing,
			openModal,
			openCell,
			cancelOpening,
			closeModal,
			openEntry,
			startPicking,
			setStartPicking,
			showToast,
			dismissToast,
			undoToast,
		}),
		[
			state,
			opening,
			isUndoing,
			openModal,
			openCell,
			cancelOpening,
			closeModal,
			openEntry,
			startPicking,
			setStartPicking,
			showToast,
			dismissToast,
			undoToast,
		]
	);
	return <ModalContext.Provider value={value}>{children}</ModalContext.Provider>;
}

export function useModal(): ModalValue {
	const value = useContext(ModalContext);
	if (!value) throw new Error("useModal needs a ModalProvider");
	return value;
}
