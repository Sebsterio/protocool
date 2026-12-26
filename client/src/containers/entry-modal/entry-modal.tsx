import type { OpenedCell } from "@/contexts/modal";
import { effectiveLevel, hasOnlyLogs } from "@/data/entry-utils";
import { useId, useRef } from "react";

import { Button, Fieldset, Glyph, Input, Menu, Text } from "@/components";
import { fromLocalDate } from "@/utils/date";
import { moveOnEnter } from "@/utils/focus";

import { DetailsSection, LevelsSection } from "./components";
import type { Day } from "./entry-modal.utils";
import type { useEntryDraft } from "./use-entry-draft";
import type { useLevelDraft } from "./use-level-draft";

import "./entry-modal.scss";

interface EntryModalProps {
	cell: OpenedCell;
	day: Day;
	/** The heading's id, which names the dialog. */
	titleId?: string;
	/** Closing waits for a write: the modal is blocked until it has committed or failed. */
	isPending: boolean;
	entryDraft: ReturnType<typeof useEntryDraft>;
	levelDraft: ReturnType<typeof useLevelDraft>;
}

// The Entry modal (spec: tracker.md, M-1 to M-30). It stores every edit by itself (`useEntryDraft`)
const EntryModal = ({
	cell: { date, target, entry },
	day,
	titleId,
	isPending,
	entryDraft,
	levelDraft,
}: EntryModalProps) => {
	const notesId = useId();
	const doneButton = useRef<HTMLButtonElement>(null);
	const { draft, isStored, setNotes, setRows, setLevel, leaveField, touch, close } = entryDraft;
	const { known, custom, setCustom, customLevel, plannedLevel, toggleCustom, followTap } =
		levelDraft;
	const { rows, notes, level } = draft;
	const typedLevel = customLevel();
	const isEmpty = !rows.length && !notes.trim() && !(typedLevel === undefined ? level : typedLevel);

	const header = (
		<div className="entry-modal__header">
			<div className="entry-modal__title">
				<h2 className="heading" id={titleId}>
					{entry ? "Edit entry" : "Add entry"}
				</h2>
				<Text secondary>
					<span>{target.name}</span>, <span>{fromLocalDate(date).toDateString()}</span>
				</Text>
			</div>
			<Button plain glyph="move" text="Move" handler={() => close("move")} disabled={isEmpty} />
			<Button
				plain
				glyph="duplicate"
				text="Duplicate"
				handler={() => close("duplicate")}
				disabled={isEmpty}
			/>
		</div>
	);

	const footer = (
		<div className="entry-modal__footer">
			{/* Always there, so that nothing moves when it shows. It is announced once per opening (M-20) */}
			<span
				className="entry-saved"
				data-shown={isStored && typedLevel === undefined}
				aria-hidden="true"
			>
				<Glyph name="check" />
				Saved
			</span>
			<span className="sr-only" aria-live="polite">
				{draft.hasStored && "Saved"}
			</span>
			<Button ref={doneButton} filled text="Done" handler={() => close()} />
		</div>
	);

	return (
		// The user is busy with the entry (M-29)
		<div
			className="entry-modal"
			onKeyDownCapture={touch}
			onPointerDownCapture={touch}
			onInputCapture={touch}
		>
			<Fieldset disabled={isPending}>
				<Menu header={header} footer={footer} contentLabel="Entry">
					{target.description && <p className="entry-modal__description">{target.description}</p>}

					{/* One column on a phone, two on a wide screen (M-27) */}
					<div
						className="entry-modal__sections"
						onBlur={leaveField}
						onKeyDown={(e) => moveOnEnter(e, doneButton.current)}
					>
						<section className="entry-modal__section entry-modal__section--notes">
							<h3>
								<label htmlFor={notesId}>Notes</label>
							</h3>
							<Input
								type="textarea"
								id={notesId}
								name="notes"
								rows={3}
								value={notes}
								handler={setNotes}
							/>
						</section>

						{/* A target with no metrics has no Details section (M-4) */}
						{!!target.metrics.length && (
							<section className="entry-modal__section entry-modal__section--details">
								<h3>Details</h3>
								<DetailsSection target={target} day={day} rows={rows} setRows={setRows} />
							</section>
						)}

						<section className="entry-modal__section entry-modal__section--level">
							<h3>Level</h3>
							<LevelsSection
								{...{ target, day, known, custom, setCustom }}
								level={effectiveLevel({ details: rows, level })}
								canPlan={!hasOnlyLogs(rows)}
								onTap={(tapped) => {
									followTap(tapped);
									// None without a level has nothing to store
									if (tapped || level) close("close", tapped);
									else close();
								}}
								onCustom={(isPlanned) => {
									const typed = isPlanned ? plannedLevel() : customLevel();
									toggleCustom(typed);
									if (typed !== undefined) setLevel(typed);
								}}
							/>
						</section>
					</div>
				</Menu>
			</Fieldset>
		</div>
	);
};

export default EntryModal;
