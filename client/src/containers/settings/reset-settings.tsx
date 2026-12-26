import { resetAppearance } from "@/data/appearance";
import { useId, useState } from "react";

import { AskDialog } from "@/containers/modal/components";
import { announce } from "@/utils/announce";

/** Puts every device setting back to its default, after a question (A-35). */
export const ResetSettings = () => {
	const [isAsking, setAsking] = useState(false);
	const helpId = useId();
	const reset = () => {
		resetAppearance();
		setAsking(false);
		announce("Settings reset.");
	};
	return (
		<div className="settings-reset">
			<hr />
			<button
				type="button"
				className="button"
				aria-describedby={helpId}
				onClick={() => setAsking(true)}
			>
				Reset settings to default
			</button>
			<p id={helpId}>Your entries, protocols and account stay as they are.</p>
			{isAsking && (
				<AskDialog
					title="Reset settings to default?"
					choices={[{ label: "Reset", onChoose: reset }]}
					onCancel={() => setAsking(false)}
				>
					<p>
						All settings on this device go back to their defaults, and so does the width of the
						Tracker&apos;s target column. Your entries, protocols and account stay as they are.
					</p>
				</AskDialog>
			)}
		</div>
	);
};
