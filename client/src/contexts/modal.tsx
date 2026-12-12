// The modal (the menus that open over a page), the pick mode of "Duplicate" in the Entry modal (D-1 to D-3), and the
// toast that follows a Delete there (M-17). Replaces the Redux `modal` slice. None of this state is persisted.
import { readEntry, restoreEntry } from "@/data/entries";
import type { Deletion, EntryRead } from "@/data/entries";
import type { Target } from "@/data/protocol-targets";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { errorMessage, useAlert, useCommit } from "./alert";

export type ModalMode = "entry" | "protocol-target" | "protocol";

// The data differs by mode (each menu documents its own); the modal only carries it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ModalData = Record<string, any>;

/** A tracker cell: what it is, never what it seemed to hold when it was drawn (ADR 0034). */
export interface CellRef {
	/** Local date, `YYYY-MM-DD`. */
	date: string;
	/** Days from today: the Entry modal's day rules depend on it. */
	dateOffset: number;
	target: Target;
}

/** What the Delete toast shows, what Undo writes back, and the deletion it expects to find (M-17). */
export interface DeletedEntry extends Deletion {
	summary: string;
	/** Undo found something newer than the deletion and wrote nothing: the toast says so. */
	isOvertaken?: boolean;
}

interface ModalState {
	isOpen: boolean;
	mode: ModalMode | null;
	data: ModalData;
	/**
	 * The cell just clicked, while its entry is read; a new object per click, so it also identifies the read. Never set
	 * while the modal or the confirmation is open: its result would replace what is open there.
	 */
	opening: CellRef | null;
	/** Duplicate: the source cell, holding its entry and stamp as saved, while the user picks a destination (D-1, D-5). */
	picking: ModalData | null;
	/** Duplicate: the picked destination that already holds an entry, until the user confirms (D-3). */
	confirming: ModalData | null;
	deleted: DeletedEntry | null;
}

interface ModalValue extends Omit<ModalState, "opening"> {
	isPickingDate: boolean;
	/** Undo is writing the deleted entry back: the toast stays, blocked, until that has committed (M-17). */
	isUndoing: boolean;
	openModal: (modal: { mode: ModalMode; data: ModalData }) => void;
	/**
	 * A click on a tracker cell; ignored once the modal or the confirmation is open. Reads the cell's entry, then opens
	 * the Entry modal on it, or in the pick mode takes it as the destination: a filled one asks first (D-3), an empty one
	 * opens the copy (D-2). A failed read shows the alert and changes nothing else. Also ignored on the cell that Undo is
	 * restoring: opening it ends the toast, and if the write then failed, the deleted entry would be lost.
	 */
	openCell: (cell: CellRef) => void;
	/** Forgets a cell whose entry is still being read. */
	cancelOpening: () => void;
	/** Closes the modal; it also ends a Duplicate. The toast stays. */
	closeModal: () => void;
	/**
	 * Hides the Entry modal and waits for a destination cell (D-1). `source` is the cell with its entry as just saved and
	 * that save's stamp (D-5): the source's modal returns with them, so its next save doesn't take this one for a change
	 * from elsewhere (M-24).
	 */
	startDuplicate: (source: ModalData) => void;
	/** Leaves the pick mode, and the source's modal returns (D-1). */
	cancelPicking: () => void;
	/** Opens the copy on the destination that asked; Save will replace its entry (D-3). */
	confirmReplace: () => void;
	/** Leaves the destination as it was, and the pick mode goes on (D-3). */
	cancelReplace: () => void;
	showDeleted: (deleted: DeletedEntry) => void;
	/** Ends this toast; does nothing once another one has replaced it, whose Undo is the only way back for its entry. */
	dismissDeleted: (deleted: DeletedEntry) => void;
	/**
	 * Writes the deleted entry again, then ends the toast. When something newer has replaced the deletion, it writes
	 * nothing, and the toast says so (M-17). A failure shows the alert, and the toast stays.
	 */
	undoDelete: (deleted: DeletedEntry) => void;
}

const CLOSED = {
	isOpen: false,
	mode: null,
	data: {},
	opening: null,
	picking: null,
	confirming: null,
};
const ModalContext = createContext<ModalValue | null>(null);

// Whether the toast is about an entry of this cell
const isCellOf = (deleted: DeletedEntry | null, cell: ModalData) =>
	!!deleted && deleted.entry.date === cell.date && deleted.entry.targetId === cell.target?.id;

// Opening the Entry modal on the cell whose entry the toast could restore ends the toast: Undo would otherwise
// overwrite what the user writes there next (M-17)
const toastAfterOpening = (deleted: DeletedEntry | null, mode: ModalMode, cell: ModalData) =>
	mode === "entry" && isCellOf(deleted, cell) ? null : deleted;

// The Entry modal on a destination, prefilled with the source's saved entry (D-2)
const copyOnto = (s: ModalState, cell: ModalData): ModalState => ({
	...s,
	...CLOSED,
	isOpen: true,
	mode: "entry",
	data: { ...cell, template: s.picking?.entry },
	deleted: toastAfterOpening(s.deleted, "entry", cell),
});

// The clicked cell with its entry and stamp from one read: the pick mode's destination (D-2, D-3), or the cell to edit
// (M-1)
const withEntry = (s: ModalState, opening: CellRef, read: EntryRead): ModalState => {
	const cell = { ...opening, ...read };
	if (s.picking) return read.entry ? { ...s, opening: null, confirming: cell } : copyOnto(s, cell);
	return {
		...s,
		...CLOSED,
		isOpen: true,
		mode: "entry",
		data: cell,
		deleted: toastAfterOpening(s.deleted, "entry", cell),
	};
};

export function ModalProvider({ children }: { children: ReactNode }) {
	const [state, setState] = useState<ModalState>({ ...CLOSED, deleted: null });
	const { opening } = state;
	const { showAlert } = useAlert();
	const { isPending: isUndoing, commit: commitUndo } = useCommit();

	// Reads the clicked cell's entry. Only the read of the current `opening` counts: another click replaces it, and
	// whatever opens or closes the modal or asks to confirm clears it, so a late result does nothing. The updaters check
	// it too, for a result that arrives between such a transition and this effect's cleanup.
	useEffect(() => {
		if (!opening) return;
		let current = true;
		readEntry(opening.date, opening.target.id).then(
			(read) => {
				if (current) setState((s) => (s.opening === opening ? withEntry(s, opening, read) : s));
			},
			(error: unknown) => {
				if (!current) return;
				showAlert(errorMessage(error));
				setState((s) => (s.opening === opening ? { ...s, opening: null } : s));
			}
		);
		return () => {
			current = false;
		};
	}, [opening, showAlert]);

	// The click may come after a result was applied but before it rendered, when the grid can still be clicked. The
	// modal or the confirmation is then already open, and the click is dropped like one on the page behind it.
	const openCell = useCallback(
		({ date, dateOffset, target }: CellRef) =>
			setState((s) =>
				s.isOpen || s.confirming || (isUndoing && isCellOf(s.deleted, { date, target }))
					? s
					: { ...s, opening: { date, dateOffset, target } }
			),
		[isUndoing]
	);
	const cancelOpening = useCallback(
		() => setState((s) => (s.opening ? { ...s, opening: null } : s)),
		[]
	);

	const openModal = useCallback(
		({ mode, data }: { mode: ModalMode; data: ModalData }) =>
			setState((s) => ({
				...s,
				...CLOSED,
				isOpen: true,
				mode,
				data,
				deleted: toastAfterOpening(s.deleted, mode, data),
			})),
		[]
	);
	const closeModal = useCallback(() => setState((s) => ({ ...s, ...CLOSED })), []);
	const startDuplicate = useCallback(
		(source: ModalData) => setState((s) => ({ ...s, ...CLOSED, picking: source })),
		[]
	);
	const cancelPicking = useCallback(
		() =>
			setState((s) =>
				s.picking ? { ...s, ...CLOSED, isOpen: true, mode: "entry", data: s.picking } : s
			),
		[]
	);
	const confirmReplace = useCallback(
		() => setState((s) => (s.confirming ? copyOnto(s, s.confirming) : s)),
		[]
	);
	const cancelReplace = useCallback(() => setState((s) => ({ ...s, confirming: null })), []);
	const showDeleted = useCallback(
		(deleted: DeletedEntry) => setState((s) => ({ ...s, deleted })),
		[]
	);
	// Only this toast: its timer can still fire between a later Delete's toast appearing and React's cleanup of this one
	const dismissDeleted = useCallback(
		(deleted: DeletedEntry) =>
			setState((s) => (s.deleted === deleted ? { ...s, deleted: null } : s)),
		[]
	);
	// A new write with a new stamp, which wins like any later one (ADR 0032), but only over the deletion itself
	const undoDelete = useCallback(
		(deleted: DeletedEntry) =>
			void commitUndo(async () => {
				const { entry, stamp } = deleted;
				const result = await restoreEntry(entry.date, entry.targetId, entry, stamp);
				if (result.status !== "changed") return dismissDeleted(deleted);
				setState((s) =>
					s.deleted === deleted ? { ...s, deleted: { ...deleted, isOvertaken: true } } : s
				);
			}),
		[commitUndo, dismissDeleted]
	);

	const value = useMemo(
		() => ({
			...state,
			// Already while the cell is read: an Undo there would make the result stale. A failed read brings the toast back.
			deleted: state.opening
				? toastAfterOpening(state.deleted, "entry", state.opening)
				: state.deleted,
			isPickingDate: !!state.picking,
			isUndoing,
			openModal,
			openCell,
			cancelOpening,
			closeModal,
			startDuplicate,
			cancelPicking,
			confirmReplace,
			cancelReplace,
			showDeleted,
			dismissDeleted,
			undoDelete,
		}),
		[
			state,
			isUndoing,
			openModal,
			openCell,
			cancelOpening,
			closeModal,
			startDuplicate,
			cancelPicking,
			confirmReplace,
			cancelReplace,
			showDeleted,
			dismissDeleted,
			undoDelete,
		]
	);
	return <ModalContext.Provider value={value}>{children}</ModalContext.Provider>;
}

export function useModal(): ModalValue {
	const value = useContext(ModalContext);
	if (!value) throw new Error("useModal needs a ModalProvider");
	return value;
}
