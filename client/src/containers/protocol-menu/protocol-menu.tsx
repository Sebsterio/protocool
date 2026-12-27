import { useAlert, useCommit } from "@/contexts/alert";
import { NEW_TARGET } from "@/contexts/modal";
import type { PageMenu } from "@/contexts/modal";
import type { ProtocolChanges } from "@/data/protocol-edits";
import { MAX_TARGETS } from "@/data/protocol-targets";
import type { Target } from "@/data/protocol-targets";
import type { SavedProtocol } from "@/data/protocols";
import { DATA_LIMITS, isTooLargeToPublish } from "@app/shared";
import type { OwnPublished } from "@app/shared";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router";

import {
	Button,
	Card,
	Cards,
	Fieldset,
	Heading,
	Page,
	PageTitle,
	Text,
	TextArea,
	TextInput,
} from "@/components";
import { AskDialog, afterDialogStep } from "@/containers/modal/components";
import NotFound from "@/containers/not-found";
import { UnpublishDialog } from "@/containers/own-published";
import { ProtocolSources } from "@/containers/protocol-sources";
import { PRIVATE_PROTOCOLS_PATH } from "@/routes/paths";
import { cleanInput } from "@/utils/text";

import { HiddenTargetCard, PublishDialog, TargetCard, TargetLibraryDialog } from "./components";

import "./protocol-menu.scss";

type Field = "name" | "description";
/** An edited field: its text, and the saved value the edit started from. */
interface Edit {
	text: string;
	from: string;
}

/** Why the server would refuse to publish or update the protocol (P-31, P-32, P-36); null when it wouldn't. */
const publishProblem = (protocol: SavedProtocol, isUpdate: boolean, isLibraryFull: boolean) => {
	const { targets, sources } = protocol;
	const refusal = isUpdate
		? "You can't update the published protocol"
		: "You can't publish this protocol";
	const closed = sources.find((source) => !source.allowRepublish);
	if (closed)
		return `${refusal}: ${closed.author} doesn't allow others to republish "${closed.name}".`;
	if (targets.every((target) => target.hidden)) return `${refusal}: it has no visible target.`;
	if (isTooLargeToPublish(protocol))
		return `${refusal}: it is too large. Shorten its descriptions, or hide or delete some targets.`;
	if (isLibraryFull)
		return `${refusal}: you have as many in the library as you can. Unpublish one of them first, in the public list.`;
	return null;
};

interface ProtocolMenuProps {
	protocol: SavedProtocol;
	/** The protocol was deleted elsewhere; `protocol` is what it held before that. */
	isDeleted: boolean;
	/** Resolves to the protocol as saved. */
	updateProtocol: (changes: ProtocolChanges) => Promise<SavedProtocol>;
	hideTarget: (targetId: string) => Promise<void>;
	deleteTarget: (targetId: string, deleteData: boolean) => Promise<void>;
	duplicateTarget: (targetId: string) => void;
	moveTarget: (targetId: string, direction: "up" | "down") => void;
	showTarget: (targetId: string) => void;
	addTargets: (targets: Target[]) => Promise<void>;
	openModal: (menu: PageMenu) => void;
	canPublish: boolean;
	/** Calls `ask` once it is known whether the protocol is in the library. */
	askToPublish: (ask: () => void) => void;
	isPreparing: boolean;
	publish: (allowRepublish: boolean) => void;
	isPublishing: boolean;
	/** This page has just published the protocol as it is. */
	isPublished: boolean;
	/** The protocol's copy in the library; undefined without one, or when that isn't known. */
	published: OwnPublished | undefined;
	/** No room for another one. */
	isLibraryFull: boolean;
	unpublish: (publishedId: string, onDone: () => void) => void;
	isUnpublishing: boolean;
}

const ProtocolMenu = ({
	protocol,
	isDeleted,
	updateProtocol,
	hideTarget,
	deleteTarget,
	duplicateTarget,
	moveTarget,
	showTarget,
	addTargets,
	openModal,
	canPublish,
	askToPublish,
	isPreparing,
	publish,
	isPublishing,
	isPublished,
	published,
	isLibraryFull,
	unpublish,
	isUnpublishing,
}: ProtocolMenuProps) => {
	const navigate = useNavigate();
	const { showAlert } = useAlert();
	// Save and the delete dialog's choices: the editor is blocked until the write has committed
	const { isPending, commit } = useCommit();
	const { targets } = protocol;

	// The saved name and description: the live protocol's, except right after a Save. Then they're what it wrote (the
	// name is trimmed), until the live protocol follows
	const [live, setLive] = useState(protocol);
	const [saved, setSaved] = useState(protocol);
	if (live !== protocol) {
		setLive(protocol);
		setSaved(protocol);
	}
	// Only the fields the user edited; the others show the saved values, and Save leaves them alone
	const [draft, setDraft] = useState<Partial<Record<Field, Edit>>>({});
	const name = draft.name?.text ?? saved.name;
	const description = draft.description?.text ?? saved.description;
	const isDirty = name !== saved.name || description !== saved.description;
	const descriptionRef = useRef<HTMLTextAreaElement>(null);

	useLayoutEffect(() => {
		const input = descriptionRef.current;
		if (!input) return;

		const fitDescription = () => {
			// Measure from the native four rows so a shorter draft can shrink back to that height.
			input.style.removeProperty("--description-height");
			if (getComputedStyle(input).resize !== "none") return;
			const border = input.offsetHeight - input.clientHeight;
			input.style.setProperty("--description-height", `${input.scrollHeight + border}px`);
		};

		fitDescription();
		if (typeof ResizeObserver === "undefined") return;
		let width = input.getBoundingClientRect().width;
		let frame = 0;
		const observer = new ResizeObserver(() => {
			const nextWidth = input.getBoundingClientRect().width;
			if (nextWidth === width) return;
			width = nextWidth;
			cancelAnimationFrame(frame);
			// Resize outside the observer callback, since sizing the textarea also changes its observed height.
			frame = requestAnimationFrame(fitDescription);
		});
		observer.observe(input);
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [description]);

	// The target whose Delete asks Hide, Archive or Delete (P-21; a hidden one has no Hide, P-20), and whether the
	// Hidden section is open (P-20)
	const [deleting, setDeleting] = useState<Target | null>(null);
	const [showHidden, setShowHidden] = useState(false);
	const [isAdding, setAdding] = useState(false);

	const [isAskingToPublish, setAskingToPublish] = useState(false);
	// The user's choice: a publish that failed is asked again as it was. Each new question starts with what holds for the
	// published copy, or ticked (P-32)
	const [choice, setChoice] = useState<boolean | null>(null);
	const allowRepublish = choice ?? published?.allowRepublish ?? true;
	const stopAsking = () => {
		setAskingToPublish(false);
		setChoice(null);
	};
	const problem =
		canPublish && !isPublished ? publishProblem(protocol, !!published, isLibraryFull) : null;
	// Something changed elsewhere while the dialog was open, so there is nothing to ask any more
	if (isAskingToPublish && (!canPublish || problem)) stopAsking();
	const [isAskingToUnpublish, setAskingToUnpublish] = useState(false);
	if (isAskingToUnpublish && !published) setAskingToUnpublish(false);

	const visible = targets.filter((t) => !t.hidden);
	const hidden = targets.filter((t) => t.hidden);
	// Hidden targets count toward the limit (P-19)
	const full = targets.length >= MAX_TARGETS;

	const editTarget = (targetId: string) =>
		openModal({ mode: "protocol-target", protocolId: protocol.id, targetId });

	// A target hidden meanwhile (by another tab) has no Hide either
	const canHide = !(deleting && (targets.find((t) => t.id === deleting.id) ?? deleting).hidden);

	// P-21: Hide keeps the target in place, hidden; Archive removes it and keeps its entries; Delete also deletes them
	const removeTarget = (target: Target, how: "hide" | "archive" | "delete") =>
		commit(async () => {
			if (how === "hide") await hideTarget(target.id);
			else await deleteTarget(target.id, how === "delete");
			setDeleting(null);
		});

	const handleSubmit = () => {
		if (!name.trim() || name.trim().length > DATA_LIMITS.protocolName)
			return showAlert(`The protocol name must be 1 to ${DATA_LIMITS.protocolName} characters.`);
		if (description.length > DATA_LIMITS.protocolDescription)
			return showAlert(
				`The description can be up to ${DATA_LIMITS.protocolDescription} characters.`
			);
		// Against the value the edit started from, not the live one: a field whose text is back at that value (or has only
		// spaces added to the name) wasn't edited, so a change made elsewhere stays
		const changes: ProtocolChanges = {};
		if (draft.name && name.trim() !== draft.name.from) changes.name = name;
		if (draft.description && description !== draft.description.from)
			changes.description = description;
		commit(async () => {
			setSaved(await updateProtocol(changes));
			setDraft({});
		});
	};

	// Typing the saved value again leaves the field unedited
	const handleEdit = (field: Field, text: string) => {
		const { [field]: previous, ...others } = draft;
		// A draft that equals the saved value (another tab saved the same text) is clean, so the edit starts over from it
		const from = previous && previous.text !== saved[field] ? previous.from : saved[field];
		setDraft(text === saved[field] ? others : { ...others, [field]: { text, from } });
	};

	// With no in-app history to go back to (a deep link or reload), go to the protocols list
	const goBack = () =>
		afterDialogStep(() =>
			window.history.state?.idx > 0 ? navigate(-1) : navigate(PRIVATE_PROTOCOLS_PATH)
		);

	// Deleted elsewhere, with nothing left here to lose
	if (isDeleted && !isDirty && !deleting && !isAdding) return <NotFound />;

	return (
		<Page top>
			<PageTitle text={`Edit ${saved.name}`} />
			<Fieldset disabled={isPending}>
				<div className="protocol-menu__header">
					<Button iconOnly glyph="back" text="Done" handler={goBack} />
					<Heading>Edit protocol</Heading>
					{canPublish && (
						<Button
							outlined
							text={
								isPublishing
									? "Publishing"
									: isPublished
										? "Published"
										: published
											? "Update"
											: "Publish"
							}
							handler={() => askToPublish(() => setAskingToPublish(true))}
							disabled={!!problem}
							busy={isPreparing || isPublishing || isPublished}
						/>
					)}
				</div>

				<div className="protocol-menu__body">
					<div className="protocol-menu__column">
						{problem && <Text>{problem}</Text>}
						{published && (
							<div className="protocol-menu__published">
								<Text>
									In the library since {new Date(published.publishedAt).toDateString()}
									{published.updatedAt &&
										`, updated ${new Date(published.updatedAt).toDateString()}`}
								</Text>
								<Button
									outlined
									text="Unpublish"
									handler={() => setAskingToUnpublish(true)}
									disabled={isPreparing || isPublishing}
								/>
							</div>
						)}
						<Card label="Protocol">
							<TextInput
								name="name"
								label="Name"
								value={name}
								handler={(text) => handleEdit("name", cleanInput(text))}
							/>
							<TextArea
								name="description"
								label="Description"
								textareaRef={descriptionRef}
								rows={4}
								value={description}
								handler={(text) => handleEdit("description", cleanInput(text, { multiline: true }))}
							/>
							<div className="protocol-menu__save">
								<Button outlined text="Cancel" handler={() => setDraft({})} disabled={!isDirty} />
								<Button filled text="Save" handler={handleSubmit} disabled={!isDirty} />
							</div>
						</Card>
						<ProtocolSources sources={protocol.sources} />
					</div>

					<div className="protocol-menu__column">
						{/* From the target library or custom (P-17, P-39); none past 30 (P-19) */}
						<div className="protocol-menu__title">
							<h3>Targets</h3>
							<Button
								plain
								glyph="add"
								text="Add target"
								handler={() => setAdding(true)}
								disabled={full}
							/>
						</div>

						<Cards columns={3}>
							{visible.map((target) => (
								<TargetCard
									key={target.id}
									target={target}
									canDuplicate={!full}
									onDelete={() => setDeleting(target)}
									onDuplicate={() => duplicateTarget(target.id)}
									onMove={(direction) => moveTarget(target.id, direction)}
									onEdit={() => editTarget(target.id)}
								/>
							))}
						</Cards>

						{/* Hidden targets: a collapsed section, each with Show, Edit and Delete (P-20, P-22) */}
						{!!hidden.length && (
							<>
								<button
									type="button"
									className="button button--outlined protocol-menu__hidden"
									aria-expanded={showHidden}
									onClick={() => setShowHidden(!showHidden)}
								>
									Hidden ({hidden.length})
								</button>
								{showHidden && (
									<Cards columns={3}>
										{hidden.map((target) => (
											<HiddenTargetCard
												key={target.id}
												target={target}
												onShow={() => showTarget(target.id)}
												onEdit={() => editTarget(target.id)}
												onDelete={() => setDeleting(target)}
											/>
										))}
									</Cards>
								)}
							</>
						)}
					</div>
				</div>
			</Fieldset>

			{isAdding && (
				<TargetLibraryDialog
					targets={targets}
					isPending={isPending}
					onClose={() => setAdding(false)}
					onCustom={() => {
						// The list is gone, and the focus back on Add target, before the editor opens and notes where it came from
						flushSync(() => setAdding(false));
						editTarget(NEW_TARGET);
					}}
					onAdd={(added) =>
						commit(async () => {
							await addTargets(added);
							setAdding(false);
						})
					}
				/>
			)}

			{isAskingToPublish && !deleting && (
				<PublishDialog
					name={saved.name}
					isUpdate={!!published}
					isDirty={isDirty}
					allowRepublish={allowRepublish}
					onAllowRepublish={setChoice}
					onCancel={stopAsking}
					publish={() => {
						setAskingToPublish(false);
						setChoice(allowRepublish);
						publish(allowRepublish);
					}}
				/>
			)}

			{isAskingToUnpublish && published && (
				<UnpublishDialog
					name={published.name}
					isPending={isUnpublishing}
					onCancel={() => setAskingToUnpublish(false)}
					unpublish={() => unpublish(published.id, () => setChoice(null))}
				/>
			)}

			{deleting && (
				<AskDialog
					title={`Delete ${deleting.name}?`}
					onCancel={() => setDeleting(null)}
					isPending={isPending}
					choices={[
						...(canHide ? [{ label: "Hide", onChoose: () => removeTarget(deleting, "hide") }] : []),
						{ label: "Archive", onChoose: () => removeTarget(deleting, "archive") },
						{ label: "Delete", onChoose: () => removeTarget(deleting, "delete") },
					]}
				>
					{canHide && <p>Hide keeps it in the protocol, out of the tracker, with its entries.</p>}
					<p>Archive removes it from the protocol and keeps its entries.</p>
					<p>Delete removes it and deletes its entries.</p>
				</AskDialog>
			)}
		</Page>
	);
};

export default ProtocolMenu;
