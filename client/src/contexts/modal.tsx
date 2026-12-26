// The modal (the menus that open over a page) and the toast with Undo, such as the one after a deletion
// (M-17). Replaces the Redux `modal` slice. None of this state is persisted. The pick mode of Duplicate and Move belongs
// to the Tracker (`useTransfer`).
import { readCell, restoreEntries } from "@/data/entries";
import type { CellRead, CellUndo } from "@/data/entries";
import type { EntryParts } from "@/data/entry-utils";
import type { ProtocolSummary } from "@app/shared";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { ReactNode } from "react";

import { announce } from "@/utils/announce";

import { errorMessage, useAlert, useCommit } from "./alert";
import type { Commit } from "./alert";

/** A tracker cell: what it is, never what it seemed to hold when it was drawn (ADR 0034). */
export interface CellRef {
	/** Local date, `YYYY-MM-DD`. */
	date: string;
	targetId: string;
}

/**
 * A cell with what the read at its click found, which decided what opened. The Entry modal starts from this, and it needs
 * the target even when no protocol holds it any more (ADR 0032).
 */
export interface OpenedCell extends CellRef, CellRead {}

/** What an Entry modal that closed for a pick had stored, and what its Undo would have put back (D-1). */
export interface EntryResume {
	stored: EntryParts;
	baseline: EntryParts;
}

/** Duplicate and Move, which write without the modal (D-7, D-8). */
export type TransferKind = "duplicate" | "move";

/** With `resume`, cancelling the pick opens the source's modal again (D-1). */
export type StartPicking = (kind: TransferKind, source: CellRef, resume?: EntryResume) => void;

/** In place of a target id: Add target's blank target, which only its editor holds until Save (P-17). */
export const NEW_TARGET = "new";

interface EntryMenu {
	mode: "entry";
	cell: OpenedCell;
	/** The modal returns after a cancelled pick (D-1). */
	resume?: EntryResume;
}
interface TargetMenu {
	mode: "protocol-target";
	protocolId: string;
	/** A target of the protocol, or `NEW_TARGET`. */
	targetId: string;
}
interface PreviewMenu {
	mode: "protocol";
	/** A library protocol, as the list has it: the preview loads the rest. */
	summary: ProtocolSummary;
}
/** What the dialog holds while it is open. */
export type Menu = EntryMenu | TargetMenu | PreviewMenu;
/** The menus that a page opens itself; the Entry modal opens through `openCell`. */
export type PageMenu = TargetMenu | PreviewMenu;

interface OpenOptions {
	/** The modal returns after a cancelled pick (D-1). */
	resume?: EntryResume;
	/** Takes the cell instead of the Entry modal. */
	onRead?: (cell: OpenedCell) => void;
}

/**
 * The cell just clicked, while it is read; a new object per click, so it also identifies the read. Only a closed modal
 * has it: elsewhere, its result would replace what is open there.
 */
interface Opening extends CellRef, OpenOptions {}
interface Closed {
	mode: "closed";
	opening: Opening | null;
}
export type ModalView = Closed | Menu;

/**
 * The toast about what a write did to a cell: what was deleted (M-17, M-28), or where a copy went and what it skipped (D-6, D-7). One shows at a time.
 */
export interface Toast extends CellRef {
	text: string;
	/**
	 * What Undo puts back in each cell that the write changed: two after a move (D-8). Without it the toast has no Undo:
	 * nothing was written.
	 */
	undo?: CellUndo[];
	/** With `undo`: the cell's name in the message that a Ctrl+Z without the toast took the write back. */
	undone?: string;
	/** Called once Undo has put everything back. */
	onUndone?: () => void;
	/** The "Saved" toast, which the user can turn off (M-28, A-36). */
	isSaved?: boolean;
	/** Undo found something newer than that write and wrote nothing: the toast says so. */
	isOvertaken?: boolean;
}

/** What follows the toast's text when Undo found something newer (M-17). */
export const OVERTAKEN = "Undo restored nothing: the entry has changed since.";

/** A write that Undo can take back. */
export interface UndoStep extends Toast {
	undo: CellUndo[];
	undone: string;
}

interface ModalState {
	view: ModalView;
	toast: Toast | null;
	/**
	 * The last write that can be taken back, for Ctrl+Z (M-33). It outlives its toast, or never had one. Nothing else
	 * ends it: once its cell holds something newer, Undo writes nothing.
	 */
	step: Toast | null;
}

interface ModalValue extends ModalState {
	/** Undo is writing: the toast stays, blocked, until that has committed (M-17). */
	isUndoing: boolean;
	/**
	 * The writes of the Tracker's quick bar and presses. They are here because the toast's Undo is blocked while one runs:
	 * the toast is about to be replaced, and the user means the later change (#422).
	 */
	quickWrite: Commit;
	openModal: (menu: PageMenu) => void;
	/**
	 * Reads the cell, then opens the Entry modal on it, or hands it to `onRead`; ignored once the modal is open. A failed
	 * read shows the alert and changes nothing else. Also ignored on the cell that Undo is restoring: opening it ends the toast, and if the write
	 * then failed, what it restores would be lost.
	 */
	openCell: (cell: CellRef, options?: OpenOptions) => void;
	/** Forgets a cell that is still being read. */
	cancelOpening: () => void;
	/** Closes the modal. The toast stays. */
	closeModal: () => void;
	/** Closes this menu, unless something else is open by now. */
	closeMenu: (menu: Menu) => void;
	/** Starts the pick mode in the Tracker on screen (D-1); null on the other pages. */
	startPicking: StartPicking | null;
	/** For the Tracker, which owns the pick mode: sets `startPicking` while it is on screen. */
	setStartPicking: (start: StartPicking | null) => void;
	/**
	 * A toast without Undo doesn't replace one with it, which can be the only way back for its entry (M-17, T-22). One
	 * with Undo is also the last step from now on.
	 */
	showToast: (toast: Toast | UndoStep) => void;
	/** Makes this the last step without a toast: only Ctrl+Z takes it back (M-33). */
	recordStep: (step: UndoStep) => void;
	/** Ends this toast; does nothing once another one has replaced it, whose Undo is the only way back for its entry. */
	dismissToast: (toast: Toast) => void;
	/**
	 * Puts back what the cell held before the toast's write, then ends the toast. When something newer has replaced that
	 * write, it writes nothing, and the toast says so (M-17, D-6). A failure shows the alert, and the toast stays.
	 */
	undoToast: (toast: Toast) => void;
	/** Ctrl+Z: does the same for the last step, and says so when that has no toast on screen (M-33). */
	undoStep: () => void;
}

const CLOSED: Closed = { mode: "closed", opening: null };
const ModalContext = createContext<ModalValue | null>(null);

/** Whether the toast is about this cell, or its Undo would write there. */
export const isCellOf = (toast: Toast | null, cell: CellRef) =>
	!!toast &&
	[toast, ...(toast.undo ?? [])].some(
		({ date, targetId }) => date === cell.date && targetId === cell.targetId
	);

// Opening the Entry modal on the cell that the toast could restore ends the toast: Undo would otherwise overwrite what
// the user writes there next (M-17)
const toastAfterOpening = (toast: Toast | null, cell: CellRef) =>
	isCellOf(toast, cell) ? null : toast;

const openingOf = (view: ModalView) => (view.mode === "closed" ? view.opening : null);
const withOpening = (s: ModalState, opening: Opening | null): ModalState =>
	s.view.mode === "closed" ? { ...s, view: { ...s.view, opening } } : s;

const showEntry = (s: ModalState, cell: OpenedCell, resume?: EntryResume): ModalState => ({
	...s,
	view: { mode: "entry", cell, resume },
	toast: toastAfterOpening(s.toast, cell),
});

/** A toast without Undo leaves one with Undo alone (T-22). */
const isKept = (shown: Toast | null, next: Toast) =>
	!next.undo && !!shown?.undo && !shown.isOvertaken;
const withToast = (s: ModalState, toast: Toast): ModalState =>
	isKept(s.toast, toast) ? s : { ...s, toast };

export function ModalProvider({ children }: { children: ReactNode }) {
	const [state, setState] = useState<ModalState>({ view: CLOSED, toast: null, step: null });
	const [startPicking, setStart] = useState<StartPicking | null>(null);
	const opening = openingOf(state.view);
	const { showAlert } = useAlert();
	const { isPending: isUndoing, commit: commitUndo } = useCommit();
	const quickWrite = useCommit();

	// Reads the clicked cell. Only the read of the current `opening` counts: another click replaces it, and whatever opens
	// or closes the modal clears it, so a late result does nothing. The updaters check it too, for a result that arrives between such a
	// transition and this effect's cleanup. So does `onRead`, with its own state.
	useEffect(() => {
		if (!opening) return;
		let current = true;
		readCell(opening.date, opening.targetId).then(
			(read) => {
				if (!current) return;
				const { date, targetId, resume, onRead } = opening;
				const cell = { date, targetId, ...read };
				setState((s) => {
					if (openingOf(s.view) !== opening) return s;
					return onRead ? withOpening(s, null) : showEntry(s, cell, resume);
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
		({ date, targetId }: CellRef, options?: OpenOptions) =>
			setState((s) =>
				isUndoing && [s.toast, s.step].some((undone) => isCellOf(undone, { date, targetId }))
					? s
					: withOpening(s, { date, targetId, ...options })
			),
		[isUndoing]
	);
	const cancelOpening = useCallback(
		() => setState((s) => (openingOf(s.view) ? withOpening(s, null) : s)),
		[]
	);

	const openModal = useCallback((menu: PageMenu) => setState((s) => ({ ...s, view: menu })), []);
	const closeModal = useCallback(() => setState((s) => ({ ...s, view: CLOSED })), []);
	const closeMenu = useCallback(
		(menu: Menu) => setState((s) => (s.view === menu ? { ...s, view: CLOSED } : s)),
		[]
	);
	// Wrapped, because React would call a bare function to get the state
	const setStartPicking = useCallback((start: StartPicking | null) => setStart(() => start), []);
	const showToast = useCallback(
		(toast: Toast) =>
			setState((s) => (toast.undo ? { ...s, toast, step: toast } : withToast(s, toast))),
		[]
	);
	const recordStep = useCallback((step: UndoStep) => setState((s) => ({ ...s, step })), []);
	// Only this toast: its timer can still fire between a later toast appearing and React's cleanup of this one
	const dismissToast = useCallback(
		(toast: Toast) => setState((s) => (s.toast === toast ? { ...s, toast: null } : s)),
		[]
	);
	const latest = useRef(state);
	useLayoutEffect(() => {
		latest.current = state;
	}, [state]);
	// A new write with a new stamp, which wins like any later one (ADR 0032), but only over the toast's own write
	const undoToast = useCallback(
		(toast: Toast) =>
			void commitUndo(async () => {
				if (!toast.undo) return;
				const result = await restoreEntries(toast.undo);
				const isDone = result.status === "written";
				const { date, targetId, text, undone } = toast;
				// For a step whose own toast isn't on screen (M-33)
				const message: Toast = isDone
					? { date, targetId, text: `Undone: ${undone}.` }
					: { date, targetId, text, isOvertaken: true };
				const shown = latest.current.toast;
				if (shown !== toast && isKept(shown, message)) {
					if (isDone) announce(message.text);
					else showAlert(`${text} ${OVERTAKEN}`);
				}
				setState((s) => {
					const next = s.step === toast ? { ...s, step: null } : s;
					if (s.toast !== toast) return withToast(next, message);
					return { ...next, toast: isDone ? null : { ...toast, isOvertaken: true } };
				});
				if (isDone) toast.onUndone?.();
			}),
		[commitUndo, showAlert]
	);
	const { step } = state;
	const undoStep = useCallback(() => step && undoToast(step), [step, undoToast]);

	const value = useMemo(
		() => ({
			...state,
			// Already while the cell is read: an Undo there would make the result stale. A failed read brings the toast back.
			toast: opening ? toastAfterOpening(state.toast, opening) : state.toast,
			isUndoing,
			quickWrite,
			openModal,
			openCell,
			cancelOpening,
			closeModal,
			closeMenu,
			startPicking,
			setStartPicking,
			showToast,
			recordStep,
			dismissToast,
			undoToast,
			undoStep,
		}),
		[
			state,
			opening,
			isUndoing,
			quickWrite,
			openModal,
			openCell,
			cancelOpening,
			closeModal,
			closeMenu,
			startPicking,
			setStartPicking,
			showToast,
			recordStep,
			dismissToast,
			undoToast,
			undoStep,
		]
	);
	return <ModalContext.Provider value={value}>{children}</ModalContext.Provider>;
}

export function useModal(): ModalValue {
	const value = useContext(ModalContext);
	if (!value) throw new Error("useModal needs a ModalProvider");
	return value;
}
