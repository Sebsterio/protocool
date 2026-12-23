import { useEffect, useId, useRef, useState } from "react";

import doneIcon from "@/assets/icons/ui/done.svg";
import notSyncedIcon from "@/assets/icons/ui/not_synced.svg";
import syncDisabledIcon from "@/assets/icons/ui/sync_disabled.svg";
import syncingIcon from "@/assets/icons/ui/syncing.svg";

import { describe } from "./sync-state";
import type { SyncState } from "./sync-state";

import "./sync-status.scss";

const icons: Record<SyncState["kind"], string> = {
	off: syncDisabledIcon,
	unconfirmed: notSyncedIcon,
	refused: notSyncedIcon,
	failed: notSyncedIcon,
	sending: syncingIcon,
	synced: doneIcon,
};

interface SyncStatusProps {
	state: SyncState;
	/** Syncs now. Resolves when that has ended, also when it failed. */
	onSync: () => Promise<void>;
}

/** The sync status over the tracker's corner: an icon that opens a panel with the details and Sync now (T-11). */
const SyncStatus = ({ state, onSync }: SyncStatusProps) => {
	const [isOpen, setIsOpen] = useState(false);
	const [isSyncing, setIsSyncing] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const toggle = useRef<HTMLButtonElement>(null);
	const panelId = useId();

	useEffect(() => {
		if (!isOpen) return;
		const closeOutside = (e: PointerEvent) => {
			if (e.target instanceof Node && !root.current?.contains(e.target)) setIsOpen(false);
		};
		document.addEventListener("pointerdown", closeOutside);
		return () => document.removeEventListener("pointerdown", closeOutside);
	}, [isOpen]);

	const sync = async () => {
		if (isSyncing) return;
		setIsSyncing(true);
		try {
			await onSync();
		} finally {
			setIsSyncing(false);
		}
	};

	// Not the state meanwhile: Sync now changes it before the outcome is known
	const { label, detail } = isSyncing
		? { label: "Syncing", detail: "Sending your changes and checking for others." }
		: describe(state);
	const isSpinning = isSyncing || (state.kind === "sending" && state.isRunning);
	let iconClass = "sync-status__icon";
	if (isSpinning) iconClass += " sync-status__icon--spinning";

	return (
		<div
			className="sync-status"
			ref={root}
			tabIndex={-1} // a click on the panel's text keeps the focus here, not in <main>
			onBlur={(e) => {
				// The panel would hide the cell that has the focus now
				if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setIsOpen(false);
			}}
			onKeyDown={(e) => {
				if (e.key !== "Escape" || !isOpen) return;
				e.stopPropagation(); // Duplicate's pick mode stays on
				setIsOpen(false);
				toggle.current?.focus();
			}}
		>
			<button
				type="button"
				className="sync-status__toggle"
				ref={toggle}
				aria-label={`Sync status: ${label}`}
				aria-expanded={isOpen}
				aria-controls={isOpen ? panelId : undefined}
				onClick={() => setIsOpen(!isOpen)}
			>
				<img src={isSpinning ? syncingIcon : icons[state.kind]} alt="" className={iconClass} />
			</button>
			{isOpen && (
				<div className="sync-status__panel" id={panelId}>
					<div role="status">
						<p className="sync-status__label">{label}</p>
						<p>{detail}</p>
					</div>
					{state.kind !== "off" && (
						// Not `disabled` meanwhile: that would drop the focus
						<button type="button" className="button" aria-disabled={isSyncing} onClick={sync}>
							{isSyncing ? "Syncing…" : "Sync now"}
						</button>
					)}
				</div>
			)}
		</div>
	);
};

export default SyncStatus;
