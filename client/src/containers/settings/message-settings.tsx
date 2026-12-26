import { saveAppearance, useAppearance } from "@/data/appearance";
import { useId } from "react";

/** Which messages show (A-36). */
export const MessageSettings = () => {
	const { savedToast } = useAppearance();
	const helpId = useId();
	return (
		<section className="settings__section message-settings" aria-labelledby="settings-messages">
			<h3 id="settings-messages">Messages</h3>
			<label>
				<input
					type="checkbox"
					checked={savedToast}
					aria-describedby={helpId}
					onChange={(e) => saveAppearance({ savedToast: e.target.checked })}
				/>
				Show “Saved” with Undo
			</label>
			<p id={helpId}>
				After you edit an entry. Messages about deleting, moving and duplicating always show.
			</p>
		</section>
	);
};
