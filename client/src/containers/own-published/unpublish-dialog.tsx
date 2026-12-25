import { AskDialog } from "@/containers/modal/components";

interface UnpublishDialogProps {
	name: string;
	isPending: boolean;
	onCancel: () => void;
	unpublish: () => void;
}

/** Asks before a protocol leaves the library (P-36). */
export const UnpublishDialog = ({ name, isPending, onCancel, unpublish }: UnpublishDialogProps) => (
	<AskDialog
		title={`Unpublish ${name}?`}
		onCancel={onCancel}
		isPending={isPending}
		choices={[{ label: "Unpublish", onChoose: unpublish }]}
	>
		<p>Nobody can find it in the library any more. Copies that others saved stay theirs.</p>
		<p>Your own protocol isn&apos;t changed.</p>
	</AskDialog>
);
