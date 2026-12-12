import type { CellRef } from "@/contexts/modal";
import type { EntryStamp } from "@/data/entries";
import type { EntryData, EntryLevel } from "@workout-optimizer/shared";
import { useState } from "react";

import { Button, Fieldset, Input, Menu, Row, Separator, Stack, Text } from "@/components";
import { fromLocalDate } from "@/utils/date";

import { DetailsSection, LevelsSection } from "./components";
import type { CustomInputs } from "./components";
import { cleanNotes, dayOf, doneOn, lineOf, openingEntry, rowOf } from "./entry-modal.utils";
import type { Row as LineRow } from "./entry-modal.utils";

/** What the modal opens on: a tracker cell, what one read found in it at that moment, and a copy to start from. */
export interface EntryCell extends CellRef {
	/** The cell's stored entry; none means the cell is empty. */
	entry?: EntryData;
	/** The version of the cell that `entry` is from, also when it was empty: a save compares it (M-24). */
	stamp: EntryStamp;
	/** Duplicate: the source's saved entry, which the modal opens on instead (D-2). */
	template?: EntryData;
}

interface EntryModalProps {
	cellData: EntryCell;
	/** The heading's id, which names the dialog. */
	titleId?: string;
	/** A write is under way: the modal is blocked until it has committed or failed. */
	isPending: boolean;
	/** The warning is open over the modal, which can't be used meanwhile: its draft is what Overwrite saves (M-24). */
	isCovered: boolean;
	/** Saves the entry, then closes the modal. */
	saveEntry: (data: EntryData) => void;
	/** Deletes the cell's stored entry, then closes the modal (M-17). */
	deleteEntry: () => void;
	/** Saves the edits, then starts picking the destination with the saved entry (D-1, D-5). */
	duplicateEntry: (data: EntryData) => void;
	closeModal: () => void;
}

// The Entry modal (spec: tracker.md, M-1 to M-22). It edits a copy of the entry in its own state; Save, a level button
// and Clear level write it, and Cancel drops it. A failed write leaves the draft as it is. "Today" is the device's
// local date (ADR 0032).
const EntryModal = ({
	cellData: { date, dateOffset, target, entry, template },
	titleId,
	isPending,
	isCovered,
	saveEntry,
	deleteEntry,
	duplicateEntry,
	closeModal,
}: EntryModalProps) => {
	const day = dayOf(dateOffset);
	const [opening] = useState(() => openingEntry(entry, template, day));

	const [rows, setRows] = useState<LineRow[]>(() => opening.details.map((l) => rowOf(target, l)));
	const [notes, setNotes] = useState(opening.notes ?? "");
	// The level as stored: Save keeps it, its state included, unless a level button, Custom or Clear level sets it
	const level = opening.level;
	// The switch starts at Logging each time the modal opens (M-13)
	const [logging, setLogging] = useState(true);
	const done = doneOn(day, logging);

	// A custom level, or one the target no longer has, opens in Custom, prefilled with its snapshot (M-21)
	const known = !!level?.levelId && target.levels.some((l) => l.id === level.levelId);
	const [customOpening] = useState<CustomInputs>(() => ({
		open: !!level && !known,
		intensity: level?.intensity,
		recovery: level?.recovery,
	}));
	const [custom, setCustom] = useState(customOpening);
	// Custom writes a level only once its inputs differ from how they opened (M-15, M-21)
	const customLevel = (): EntryLevel | undefined => {
		if (!custom.open) return undefined;
		const { intensity, recovery } = custom;
		if (intensity === customOpening.intensity && recovery === customOpening.recovery)
			return undefined;
		if (intensity === undefined && recovery === undefined) return undefined;
		return { intensity: intensity ?? 0, recovery: recovery ?? 0, done };
	};

	// The entry as the modal holds it; `chosen` is a level just tapped, or null from Clear level
	const build = (chosen?: EntryLevel | null): EntryData => {
		const data: EntryData = {
			date,
			targetId: target.id,
			details: rows.map((row) => lineOf(target, row)),
			level: chosen !== undefined ? chosen : (customLevel() ?? level),
		};
		if (notes.trim()) data.notes = notes;
		return data;
	};

	// Save, a level button (M-12) and Clear level (M-14) save the edits and close. An entry left empty is deleted by the
	// data layer, and an empty cell stays unwritten (M-22).
	const submit = (chosen?: EntryLevel | null) => saveEntry(build(chosen));

	const header = (
		<Stack compact>
			<h2 className="heading" id={titleId}>
				{entry ? "Edit entry" : "Add entry"}
			</h2>
			<Row even>
				<Text secondary>{target.name}</Text>
				<Text secondary>|</Text>
				<Text secondary>{fromLocalDate(date).toDateString()}</Text>
			</Row>
		</Stack>
	);

	const footer = (
		<Row spread>
			<Button text="Delete" handler={deleteEntry} disabled={!entry} />
			<Button text="Duplicate" handler={() => duplicateEntry(build())} disabled={!entry} />
			<Button text="Cancel" handler={closeModal} />
			<Button text="Save" handler={() => submit()} />
		</Row>
	);

	return (
		<Fieldset disabled={isPending} inert={isCovered}>
			<Menu header={header} footer={footer} contentLabel="Entry">
				<Stack compact>
					{target.description && (
						<Row>
							<Text size="small">{target.description}</Text>
						</Row>
					)}

					<Row stretch>
						<Input
							type="textarea"
							label="Notes"
							name="notes"
							rows={3}
							value={notes}
							handler={(text) => setNotes(cleanNotes(text))}
						/>
					</Row>

					{/* A target with no metrics has no Details section (M-4) */}
					{!!target.metrics.length && (
						<>
							<Separator text="Details" />
							<DetailsSection target={target} day={day} rows={rows} setRows={setRows} />
						</>
					)}

					<Separator text="Level" />
					<LevelsSection
						{...{ target, day, level, known, logging, setLogging, custom, setCustom, done }}
						onTap={(tapped) => submit(tapped)}
					/>
					{level && (
						<Row center>
							<Button text="Clear level" handler={() => submit(null)} />
						</Row>
					)}
				</Stack>
			</Menu>
		</Fieldset>
	);
};

export default EntryModal;
