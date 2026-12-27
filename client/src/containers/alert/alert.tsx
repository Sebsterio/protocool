import type { AlertKind } from "@/contexts/alert";
import { useRef } from "react";

import { Glyph } from "@/components";

import "./alert.scss";

interface AlertProps {
	message?: string;
	kind?: AlertKind;
	clearAlert: () => void;
}

/**
 * Every modal dialog names it in `aria-owns`: some screen readers hide whatever is outside an `aria-modal` dialog, and
 * the alert has to be announced and reachable there too. The dialog also has a `tabIndex`, to take the focus when the
 * alert goes.
 */
export const ALERT_ID = "alert";

// The bar under the header, above an open dialog. Its wrapper is always there, because `aria-owns` points at it
const Alert = ({ message, kind, clearAlert }: AlertProps) => {
	const isConfirmation = kind === "confirmation";
	const cameFrom = useRef<EventTarget | null>(null);

	// The button disappears with the message, so the focus goes back to where it came from. If that isn't in the open
	// dialog (Tab got here through the rest of the page), the dialog itself takes it
	const dismiss = () => {
		clearAlert();
		const dialog = document.querySelector<HTMLElement>(`[aria-owns~="${ALERT_ID}"]`);
		const from = cameFrom.current;
		const isBack =
			from instanceof HTMLElement && from.isConnected && (!dialog || dialog.contains(from));
		(isBack ? from : dialog)?.focus();
	};

	return (
		<div id={ALERT_ID}>
			<div
				className={message ? (isConfirmation ? "alert alert--confirmation" : "alert") : undefined}
			>
				{/* Keep the polite live region mounted before there is a message to announce. */}
				<div
					className={message && isConfirmation ? "alert__message" : "alert__status"}
					aria-live="polite"
					aria-atomic="true"
					role={message && isConfirmation ? "status" : undefined}
				>
					{isConfirmation ? message : undefined}
				</div>
				{message && !isConfirmation && (
					<div className="alert__message" role="alert">
						{message}
					</div>
				)}
				{message && (
					<button
						type="button"
						className="alert__close"
						aria-label="Dismiss message"
						onFocus={(e) => (cameFrom.current = e.relatedTarget)}
						onClick={dismiss}
					>
						<Glyph name="cross" />
					</button>
				)}
			</div>
		</div>
	);
};

export default Alert;
