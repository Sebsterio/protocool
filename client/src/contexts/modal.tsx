// The modal (the menus that open over a page), the pick mode of "Duplicate" in the Entry modal (D-1 to D-3), and the
// toast that follows a Delete there (M-17). Replaces the Redux `modal` slice. None of this state is persisted.
import { readCell, restoreEntry } from "@/data/entries";
import type { CellRead, Deletion, EntryStamp } from "@/data/entries";
import type { EntryData, PublicProtocol } from "@workout-optimizer/shared";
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

/** The entry as a save just wrote it, and that save's stamp. */
export interface SavedEntry {
	entry: EntryData;
	stamp: EntryStamp;
}

/** Duplicate's source, holding its entry and stamp as saved (D-5). */
export type SourceCell = OpenedCell & SavedEntry;

/** In place of a target id: Add target's blank target, which only its editor holds until Save (P-17). */
export const NEW_TARGET = "new";

interface EntryMenu {
	mode: "entry";
	cell: OpenedCell;
	/** Duplicate: the copy to start from, instead of the cell's own entry (D-2). */
	draft?: EntryData;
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
/** The menus that a page opens itself; the Entry modal opens only through `openCell`. */
export type PageMenu = TargetMenu | PreviewMenu;

/**
 * The cell just clicked, while it is read; a new object per click, so it also identifies the read. Only the states in
 * which the grid can be clicked have it: elsewhere, its result would replace what is open there.
 */
interface Openable {
	opening: CellRef | null;
}
interface Closed extends Openable {
	mode: "closed";
}
/** Duplicate: the user picks a destination (D-1). */
interface Picking extends Openable {
	mode: "picking";
	source: SourceCell;
}
/** Duplicate: the picked destination already holds an entry, until the user confirms (D-3). */
interface Confirming {
	mode: "confirming";
	source: SourceCell;
	destination: OpenedCell;
}
export type ModalView = Closed | Menu | Picking | Confirming;

/** What the Delete toast shows, what Undo writes back, and the deletion it expects to find (M-17). */
export interface DeletedEntry extends Deletion {
	summary: string;
	/** Undo found something newer than the deletion and wrote nothing: the toast says so. */
	isOvertaken?: boolean;
}

interface ModalState {
	view: ModalView;
	deleted: DeletedEntry | null;
}

interface ModalValue extends ModalState {
	/** Duplicate is under way: the next cell clicked is its destination, or that is being confirmed (D-1, D-3). */
	isPickingDate: boolean;
	/** Undo is writing the deleted entry back: the toast stays, blocked, until that has committed (M-17). */
	isUndoing: boolean;
	openModal: (menu: PageMenu) => void;
	/**
	 * A click on a tracker cell; ignored once the modal or the confirmation is open. Reads the cell, then opens the Entry
	 * modal on it, or in the pick mode takes it as the destination: a filled one asks first (D-3), an empty one opens the
	 * copy (D-2). A failed read shows the alert and changes nothing else. Also ignored on the cell that Undo is restoring:
	 * opening it ends the toast, and if the write then failed, the deleted entry would be lost.
	 */
	openCell: (cell: CellRef) => void;
	/** Forgets a cell that is still being read. */
	cancelOpening: () => void;
	/** Closes the modal; it also ends a Duplicate. The toast stays. */
	closeModal: () => void;
	/**
	 * Hides the Entry modal and waits for a destination cell (D-1). `saved` is its entry as just saved and that save's
	 * stamp (D-5): the source's modal returns with them, so its next save doesn't take this one for a change from
	 * elsewhere (M-24).
	 */
	startDuplicate: (saved: SavedEntry) => void;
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

const CLOSED: Closed = { mode: "closed", opening: null };
const ModalContext = createContext<ModalValue | null>(null);

// Whether the toast is about an entry of this cell
const isCellOf = (deleted: DeletedEntry | null, cell: CellRef) =>
	deleted?.entry.date === cell.date && deleted.entry.targetId === cell.targetId;

// Opening the Entry modal on the cell whose entry the toast could restore ends the toast: Undo would otherwise
// overwrite what the user writes there next (M-17)
const toastAfterOpening = (deleted: DeletedEntry | null, cell: CellRef) =>
	isCellOf(deleted, cell) ? null : deleted;

const openingOf = (view: ModalView) => ("opening" in view ? view.opening : null);
const withOpening = (s: ModalState, opening: CellRef | null): ModalState =>
	"opening" in s.view ? { ...s, view: { ...s.view, opening } } : s;

// The Entry modal on a cell; with `draft`, on the copy of Duplicate's source (D-2)
const openEntry = (s: ModalState, cell: OpenedCell, draft?: EntryData): ModalState => ({
	view: { mode: "entry", cell, draft },
	deleted: toastAfterOpening(s.deleted, cell),
});

// The clicked cell has been read: it is the pick mode's destination (D-2, D-3), or the cell to edit (M-1)
const afterRead = (s: ModalState, cell: OpenedCell): ModalState => {
	if (s.view.mode !== "picking") return openEntry(s, cell);
	const { source } = s.view;
	return cell.entry
		? { ...s, view: { mode: "confirming", source, destination: cell } }
		: openEntry(s, cell, source.entry);
};

export function ModalProvider({ children }: { children: ReactNode }) {
	const [state, setState] = useState<ModalState>({ view: CLOSED, deleted: null });
	const opening = openingOf(state.view);
	const { showAlert } = useAlert();
	const { isPending: isUndoing, commit: commitUndo } = useCommit();

	// Reads the clicked cell. Only the read of the current `opening` counts: another click replaces it, and whatever opens
	// or closes the modal or asks to confirm clears it, so a late result does nothing. The updaters check it too, for a
	// result that arrives between such a transition and this effect's cleanup.
	useEffect(() => {
		if (!opening) return;
		let current = true;
		readCell(opening.date, opening.targetId).then(
			(read) => {
				if (current)
					setState((s) =>
						openingOf(s.view) === opening ? afterRead(s, { ...opening, ...read }) : s
					);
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
	// modal or the confirmation is then already open, and the click is dropped like one on the page behind it.
	const openCell = useCallback(
		({ date, targetId }: CellRef) =>
			setState((s) =>
				isUndoing && isCellOf(s.deleted, { date, targetId })
					? s
					: withOpening(s, { date, targetId })
			),
		[isUndoing]
	);
	const cancelOpening = useCallback(
		() => setState((s) => (openingOf(s.view) ? withOpening(s, null) : s)),
		[]
	);

	const openModal = useCallback((menu: PageMenu) => setState((s) => ({ ...s, view: menu })), []);
	const closeModal = useCallback(() => setState((s) => ({ ...s, view: CLOSED })), []);
	const startDuplicate = useCallback(
		(saved: SavedEntry) =>
			setState((s) =>
				s.view.mode === "entry"
					? {
							...s,
							view: { mode: "picking", source: { ...s.view.cell, ...saved }, opening: null },
						}
					: s
			),
		[]
	);
	const cancelPicking = useCallback(
		() =>
			setState((s) =>
				s.view.mode === "picking" ? { ...s, view: { mode: "entry", cell: s.view.source } } : s
			),
		[]
	);
	const confirmReplace = useCallback(
		() =>
			setState((s) =>
				s.view.mode === "confirming" ? openEntry(s, s.view.destination, s.view.source.entry) : s
			),
		[]
	);
	const cancelReplace = useCallback(
		() =>
			setState((s) =>
				s.view.mode === "confirming"
					? { ...s, view: { mode: "picking", source: s.view.source, opening: null } }
					: s
			),
		[]
	);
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
			deleted: opening ? toastAfterOpening(state.deleted, opening) : state.deleted,
			isPickingDate: state.view.mode === "picking" || state.view.mode === "confirming",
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
			opening,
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
