import type { OpenedCell } from "@/contexts/modal";

import { Button, Fieldset, Input, Menu, Row, Separator, Stack, Text } from "@/components";
import { fromLocalDate } from "@/utils/date";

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
	/** The Planning / Logging switch (M-13). */
	logging: boolean;
	setLogging: (logging: boolean) => void;
	/** The state a level set now takes. */
	done: boolean;
}

// The Entry modal (spec: tracker.md, M-1 to M-30). It stores every edit by itself (`useEntryDraft`)
const EntryModal = ({
	cell: { date, target, entry },
	day,
	titleId,
	isPending,
	entryDraft,
	levelDraft,
	logging,
	setLogging,
	done,
}: EntryModalProps) => {
	const { draft, isStored, setNotes, setRows, leaveField, touch, close } = entryDraft;
	const { known, custom, setCustom, customLevel, pressCustom, discardCustom, followTap } =
		levelDraft;
	const { rows, notes, level } = draft;
	const isEmpty = !rows.length && !level && !notes.trim() && !customLevel();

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
			<Button text="Duplicate" handler={() => close("duplicate")} disabled={isEmpty} />
			<Button text="Move" handler={() => close("move")} disabled={isEmpty} />
			{/* Always there, so that nothing moves when it shows. It is announced once per opening (M-20) */}
			<span className="entry-saved" data-shown={isStored && !customLevel()} aria-hidden="true">
				Saved
			</span>
			<span className="sr-only" aria-live="polite">
				{draft.hasStored && "Saved"}
			</span>
			<Button primary text="Done" handler={() => close()} />
		</Row>
	);

	return (
		// The user is busy with the entry (M-29)
		<div onKeyDownCapture={touch} onPointerDownCapture={touch} onInputCapture={touch}>
			<Fieldset disabled={isPending}>
				<Menu header={header} footer={footer} contentLabel="Entry">
					<div onBlur={leaveField}>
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
									handler={setNotes}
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
								onTap={(tapped) => {
									followTap(tapped);
									close("close", tapped);
								}}
								onCustom={() => pressCustom(() => close())}
								onDiscard={discardCustom}
							/>
						</Stack>
					</div>
				</Menu>
			</Fieldset>
		</div>
	);
};

export default EntryModal;
