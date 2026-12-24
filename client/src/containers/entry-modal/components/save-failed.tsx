import { AskDialog } from "@/containers/modal/components";

interface SaveFailedProps {
	/** Why. */
	message: string;
	onRetry: () => void;
	onCloseAnyway: () => void;
	onCancel: () => void;
	/** What had the focus when the modal was to close: it gets it back. */
	opener: Element | null;
	isPending: boolean;
}

// Closing the modal couldn't store the last edits (M-30). Cancel returns to the modal, with the edits kept
export const SaveFailed = ({
	message,
	onRetry,
	onCloseAnyway,
	onCancel,
	opener,
	isPending,
}: SaveFailedProps) => (
	<AskDialog
		title="Your last edits aren't saved"
		choices={[
			{ label: "Try again", onChoose: onRetry },
			{ label: "Close without saving", onChoose: onCloseAnyway },
		]}
		onCancel={onCancel}
		opener={opener}
		isPending={isPending}
	>
		<p>Saving them failed: {message}</p>
	</AskDialog>
);
