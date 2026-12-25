import { AskDialog } from "@/containers/modal/components";

interface PublishDialogProps {
	name: string;
	/** It is in the library already (P-36). */
	isUpdate: boolean;
	/** The editor holds edits that aren't saved, and so aren't published. */
	isDirty: boolean;
	allowRepublish: boolean;
	onAllowRepublish: (allow: boolean) => void;
	onCancel: () => void;
	publish: () => void;
}

/** Asks before publishing or updating (P-31, P-36), and whether others may republish the copy (P-32). */
export const PublishDialog = ({
	name,
	isUpdate,
	isDirty,
	allowRepublish,
	onAllowRepublish,
	onCancel,
	publish,
}: PublishDialogProps) => (
	<AskDialog
		title={isUpdate ? `Update ${name} in the library?` : `Publish ${name}?`}
		onCancel={onCancel}
		choices={[{ label: isUpdate ? "Update" : "Publish", onChoose: publish }]}
		extra={
			<label className="modal__setting">
				<input
					type="checkbox"
					checked={allowRepublish}
					onChange={(e) => onAllowRepublish(e.target.checked)}
				/>
				Allow others to republish
			</label>
		}
	>
		{isUpdate ? (
			<p>Everyone sees the new version. Copies that others saved stay as they are.</p>
		) : (
			<>
				<p>Everyone can see it in the library, with your name, and save a copy.</p>
				<p>You can update or unpublish it later, but copies that others saved stay theirs.</p>
			</>
		)}
		{/* The focus starts after the box, so a screen reader hears of it here */}
		<p>
			Others may republish it too, {allowRepublish ? "unless you untick" : "if you tick"} the box.
		</p>
		{isDirty && <p>Your unsaved changes won&apos;t be in it.</p>}
	</AskDialog>
);
