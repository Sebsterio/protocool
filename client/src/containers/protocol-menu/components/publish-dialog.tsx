import { useState } from "react";

import { AskDialog } from "@/containers/modal/components";

interface PublishDialogProps {
	name: string;
	/** The editor holds edits that aren't saved, and so aren't published. */
	isDirty: boolean;
	onCancel: () => void;
	publish: (allowRepublish: boolean) => void;
}

/** Asks before publishing, because it can't be taken back (P-31), and whether others may republish the copy (P-32). */
export const PublishDialog = ({ name, isDirty, onCancel, publish }: PublishDialogProps) => {
	const [allowRepublish, setAllowRepublish] = useState(true);
	return (
		<AskDialog
			title={`Publish ${name}?`}
			onCancel={onCancel}
			choices={[{ label: "Publish", onChoose: () => publish(allowRepublish) }]}
			extra={
				<label className="modal__setting">
					<input
						type="checkbox"
						checked={allowRepublish}
						onChange={(e) => setAllowRepublish(e.target.checked)}
					/>
					Allow others to republish
				</label>
			}
		>
			<p>Everyone can see it in the library, with your name, and save a copy.</p>
			<p>A published protocol can&apos;t be changed or removed.</p>
			{isDirty && <p>Your unsaved changes won&apos;t be in it.</p>}
		</AskDialog>
	);
};
