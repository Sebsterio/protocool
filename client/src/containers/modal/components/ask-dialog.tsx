import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";

import { Fieldset } from "@/components";
import { ALERT_ID } from "@/containers/alert/alert";

export interface AskChoice {
	label: string;
	onChoose: () => void;
}

interface AskDialogProps {
	title: string;
	children: ReactNode;
	/** The choices besides Cancel, in order. */
	choices: AskChoice[];
	onCancel: () => void;
	/** Where the focus goes when the dialog closes; by default, where it was when the dialog opened. */
	opener?: Element | null;
	/** A choice is being carried out: the dialog is blocked until it closes or the choice fails. */
	isPending?: boolean;
}

/**
 * A confirmation over the page (`role=alertdialog`): a question, Cancel first and focused, then the choices. Escape and a
 * click outside cancel. Used by Duplicate (D-3), an entry that changed elsewhere (M-24) and the protocol and target
 * deletes (P-6, P-21).
 */
export const AskDialog = ({
	title,
	children,
	choices,
	onCancel,
	opener: givenOpener,
	isPending = false,
}: AskDialogProps) => {
	const titleId = useId();
	const textId = useId();

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape" && !isPending) onCancel();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [onCancel, isPending]);

	// Focus goes back where it was (the button that opened the dialog) when the dialog closes. Read during the first
	// render: autoFocus moves focus to Cancel before any effect runs
	const [opener] = useState(() => givenOpener ?? document.activeElement);
	useEffect(
		() => () => {
			// Only when nothing else took it meanwhile, such as a dialog that replaces this one
			if (document.activeElement !== document.body) return;
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
		},
		[opener]
	);

	return (
		<div className="modal">
			<div className="modal__bg" onClick={isPending ? undefined : onCancel}></div>
			<div
				className="modal__card"
				role="alertdialog"
				aria-modal="true"
				aria-owns={ALERT_ID}
				tabIndex={-1}
				aria-labelledby={titleId}
				aria-describedby={textId}
			>
				<h2 className="heading" id={titleId}>
					{title}
				</h2>
				<div id={textId}>{children}</div>
				<div className="modal__actions">
					<Fieldset disabled={isPending}>
						<button type="button" className="button" onClick={onCancel} autoFocus>
							Cancel
						</button>
						{choices.map(({ label, onChoose }) => (
							<button key={label} type="button" className="button" onClick={onChoose}>
								{label}
							</button>
						))}
					</Fieldset>
				</div>
			</div>
		</div>
	);
};
