import { useId, useRef } from "react";
import type { ReactNode } from "react";

import { Fieldset } from "@/components";

import { Dialog } from "./dialog";

export interface AskChoice {
	label: string;
	onChoose: () => void;
}

interface AskDialogProps {
	title: string;
	children: ReactNode;
	/** A setting of the choices, between the text and the buttons. */
	extra?: ReactNode;
	/** The choices besides Cancel, in order. */
	choices: AskChoice[];
	onCancel: () => void;
	/** The first button, which cancels. */
	cancelLabel?: string;
	/** Where the focus goes when the dialog closes; by default, where it was when the dialog opened. */
	opener?: Element | null;
	/** A choice is being carried out: the dialog is blocked until it closes or the choice fails. */
	isPending?: boolean;
}

/**
 * A confirmation over the page (`role=alertdialog`): a question, Cancel first and focused, then the choices. Escape and a
 * click outside cancel. Used by Duplicate and Move (D-3), an entry that changed elsewhere (M-24), unsaved edits of a
 * target (A-23), the protocol and target deletes (P-6, P-21), Publish (P-31, P-32), and the reset of the settings (A-35).
 */
export const AskDialog = ({
	title,
	children,
	extra,
	choices,
	onCancel,
	cancelLabel = "Cancel",
	opener,
	isPending = false,
}: AskDialogProps) => {
	const titleId = useId();
	const textId = useId();
	const cancel = useRef<HTMLButtonElement>(null);

	return (
		<Dialog
			role="alertdialog"
			aria-labelledby={titleId}
			aria-describedby={textId}
			onClose={onCancel}
			isPending={isPending}
			initialFocus={cancel}
			opener={opener}
		>
			<h2 className="heading" id={titleId}>
				{title}
			</h2>
			<div id={textId}>{children}</div>
			{extra}
			<div className="modal__actions">
				<Fieldset disabled={isPending}>
					<button type="button" className="button" onClick={onCancel} ref={cancel}>
						{cancelLabel}
					</button>
					{choices.map(({ label, onChoose }) => (
						<button key={label} type="button" className="button" onClick={onChoose}>
							{label}
						</button>
					))}
				</Fieldset>
			</div>
		</Dialog>
	);
};
