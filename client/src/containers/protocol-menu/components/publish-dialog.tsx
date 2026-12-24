import { AskDialog } from "@/containers/modal/components";

interface PublishDialogProps {
	name: string;
	/** The editor holds edits that aren't saved, and so aren't published. */
	isDirty: boolean;
	allowRepublish: boolean;
	onAllowRepublish: (allow: boolean) => void;
	onCancel: () => void;
	publish: () => void;
}

/** Asks before publishing, because it can't be taken back (P-31), and whether others may republish the copy (P-32). */
export const PublishDialog = ({
	name,
	isDirty,
	allowRepublish,
	onAllowRepublish,
	onCancel,
	publish,
}: PublishDialogProps) => (
	<AskDialog
		title={`Publish ${name}?`}
		onCancel={onCancel}
		choices={[{ label: "Publish", onChoose: publish }]}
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
		<p>Everyone can see it in the library, with your name, and save a copy.</p>
		<p>A published protocol can&apos;t be changed or removed.</p>
		{/* The focus starts after the box, so a screen reader hears of it here */}
		<p>Others may republish it too, unless you untick the box.</p>
		{isDirty && <p>Your unsaved changes won&apos;t be in it.</p>}
	</AskDialog>
);
