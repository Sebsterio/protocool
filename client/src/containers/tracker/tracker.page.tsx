import type { CellRef } from "@/contexts/modal";
import { useEntries } from "@/data/entries";
import { useCurrentProtocol } from "@/data/protocols";
import { DATA_LIMITS } from "@app/shared";
import type { EntryData } from "@app/shared";
import { useEffect, useMemo, useRef, useState } from "react";

import { PageTitle } from "@/components";
import getDateInfo, { fromLocalDate } from "@/utils/date";
import { trackerGridCellId } from "@/utils/tracker-cell";

import { Day, Side, TrackerTable, TrackerTitle } from "./components";
import type { TrackerSizes } from "./tracker.sizes";
import type { ColumnRange } from "./tracker.utils";
import { visibleTargets } from "./tracker.utils";
import { useAim } from "./use-aim";
import { useGridFocus } from "./use-grid-focus";
import { useToday } from "./use-today";
import type { PreviewOf } from "./use-transfer";

import "./vivid.scss";

// No recovery lasts longer than this (the sync's limit), so entries this far before the first day are enough to show
// every recovery that reaches into the table.
const MAX_RECOVERY_DAYS = DATA_LIMITS.recovery;

interface TrackerPageProps {
	/** The tracker scale and the cell height, in px (A-19, A-20). */
	sizes: TrackerSizes;
	/** The month shows over the grid, with a Today button (T-23). */
	hasTitle: boolean;
	/** The target column shows the names next to the icons (T-4). */
	targetsExpanded: boolean;
	/** How many lines the selected pill has room for (T-16). */
	selectedLines: number;
	selected: CellRef | null;
	/** A press on a cell: selects it, deselects it when it is selected, or picks it as Duplicate's destination. */
	pressCell: (cell: CellRef) => void;
	longPressCell: (cell: CellRef) => void;
	/** The arrow keys move the focus to this cell, and the selection with it. */
	moveSelection: (next: CellRef) => void;
	/** A pick mode is on (D-1, D-7). */
	isPickingDate: boolean;
	/** The only row that can be picked from, by target (D-8); null for any. */
	pickRow: string | null;
	/** The cell whose entry is copied or moved. */
	pickSource: CellRef | null;
	/** What a press on a cell would leave there in the pick mode. */
	previewOf: PreviewOf;
}

const TrackerPage = ({
	sizes,
	hasTitle,
	targetsExpanded,
	selectedLines,
	selected,
	pressCell,
	longPressCell,
	moveSelection,
	isPickingDate,
	pickRow,
	pickSource,
	previewOf,
}: TrackerPageProps) => {
	const { cellWidth } = sizes;
	const [cols, setCols] = useState(0); // N of cols loaded
	const [firstDayRendered, setFirstDayRendered] = useState(0); // leftmost col

	// The columns in full view, or null until that is known
	const [inView, setInView] = useState<ColumnRange | null>(null);

	/** The column in the middle of the view. */
	const [middle, setMiddle] = useState(0);

	const tableRef = useRef<HTMLDivElement>(null);

	// The day to put in the middle, counted from today. Every new object centres the table again
	const [centre, setCentre] = useState({ day: 0 });
	const [centredCount, setCentredCount] = useState(0);
	// When the columns get wider or narrower, as when a phone is rotated (T-23), the day in the middle stays
	const [lastWidth, setLastWidth] = useState(cellWidth);
	if (cellWidth !== lastWidth) {
		setLastWidth(cellWidth);
		setCentre({ day: firstDayRendered + middle });
	}

	useEffect(() => {
		// Render enough columns to overflow the table. Scrolling moves them by up to two at a time, as soon as less than one
		// is left over on a side (`moveContent`): with fewer than four to spare, the other side would run out
		// NOTE: don't extract (useEffect warning)
		const fillTable = () => {
			const table = tableRef.current;
			if (!table) return;
			let cols = Math.ceil(table.offsetWidth / cellWidth) + 4;
			if (cols % 2 === 0) cols++;

			setCols(cols);
			return cols;
		};

		const cols = fillTable();
		if (cols) {
			setFirstDayRendered(centre.day - (cols - 1) / 2);
			setCentredCount((count) => count + 1);
		}

		window.addEventListener("resize", fillTable);
		return () => window.removeEventListener("resize", fillTable);
	}, [cellWidth, centre]);

	// The protocol and the entries of the days on screen (and the days before them, for the recovery display), read
	// from the local database; a write there updates the table.
	const protocol = useCurrentProtocol();
	const today = useToday();
	const dateOf = (day: number) => getDateInfo(fromLocalDate(today), day).date;
	const fromDate = dateOf(firstDayRendered - MAX_RECOVERY_DAYS);
	const toDate = dateOf(firstDayRendered + Math.max(cols, 1) - 1);
	const loaded = useEntries(fromDate, toDate);
	// While the range changes (scrolling) keep showing the last result instead of an empty table
	const lastLoaded = useRef<EntryData[]>([]);
	if (loaded) lastLoaded.current = loaded;
	const entries = loaded ?? lastLoaded.current;

	const byCell = useMemo(
		() => new Map(entries.map((e) => [`${e.date}:${e.targetId}`, e])),
		[entries]
	);
	const byTarget = useMemo(() => {
		const map = new Map<string, EntryData[]>();
		for (const entry of entries)
			map.set(entry.targetId, [...(map.get(entry.targetId) ?? []), entry]);
		return map;
	}, [entries]);

	// Rows are the protocol's targets in order, except hidden ones (T-4, P-22)
	const targets = useMemo(() => visibleTargets(protocol), [protocol]);

	const dates = Array.from({ length: cols }, (_, i) => dateOf(firstDayRendered + i));
	const { tabStop, onCellFocus, tableHandlers } = useGridFocus({
		cellWidth,
		dates,
		targetIds: targets.map((target) => target.id),
		inView,
		today,
		onMove: moveSelection,
	});
	const { aimed, aimAt, leave: leaveAim } = useAim();
	const selectedTarget = targets.find((target) => target.id === selected?.targetId);

	return (
		<>
			<PageTitle text="Tracker" />
			{hasTitle && (
				<TrackerTitle
					date={dates[middle] ?? today}
					today={today}
					onToday={() => setCentre({ day: 0 })}
				/>
			)}
			<TrackerTable
				centredCount={centredCount}
				hasCells={!!tabStop}
				handlers={tableHandlers}
				isPicking={isPickingDate}
				isSideLoading={targetsExpanded && protocol === undefined}
				tableRef={tableRef}
				setFirstDayRendered={setFirstDayRendered}
				setInView={setInView}
				setMiddle={setMiddle}
				sizes={sizes}
				sideColumn={
					<Side
						protocol={protocol}
						isExpanded={targetsExpanded}
						isPickingDate={isPickingDate}
						isLow={sizes.lines === 1}
						selectedTargetId={selectedTarget?.id ?? null}
					/>
				}
			>
				{dates.map((date) => (
					<Day
						date={date}
						isToday={date === today}
						// Not the offset from today: when the days move after midnight, a cell keeps its date, and the focus
						key={date}
						targets={targets}
						byCell={byCell}
						byTarget={byTarget}
						pressCell={pressCell}
						longPressCell={longPressCell}
						isPickingDate={isPickingDate}
						pickRow={pickRow}
						pickSourceTargetId={pickSource?.date === date ? pickSource.targetId : null}
						previewOf={previewOf}
						aimedTargetId={isPickingDate && aimed?.date === date ? aimed.targetId : null}
						aimAt={aimAt}
						leaveAim={leaveAim}
						lineCount={sizes.lines}
						selectedLines={selectedLines}
						selectedTargetId={selected?.date === date ? (selectedTarget?.id ?? null) : null}
						tabStopTargetId={tabStop?.date === date ? tabStop.targetId : null}
						onCellFocus={onCellFocus}
					/>
				))}
				{/* The page is drawn by column, but a grid is made of rows: these empty ones take in the cells */}
				{tabStop && (
					<div role="grid" aria-label="Entries by day">
						{targets.map(({ id }) => (
							<div
								role="row"
								key={id}
								aria-owns={dates.map((date) => trackerGridCellId(date, id)).join(" ")}
							/>
						))}
					</div>
				)}
			</TrackerTable>
			{/* Not a status role, which is the toast's */}
			<p className="sr-only" aria-live="polite">
				{selected &&
					selectedTarget &&
					`Selected: ${selectedTarget.name}, ${fromLocalDate(selected.date).toDateString()}`}
			</p>
		</>
	);
};

export default TrackerPage;
