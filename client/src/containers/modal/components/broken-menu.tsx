import { Button, Fieldset, Row, Stack, Text } from "@/components";

interface BrokenMenuProps {
	/** The heading's id, which names the dialog. */
	titleId: string;
	onRetry: () => void;
	onClose: () => void;
	/** A write is under way: the dialog can't be closed until it has committed or failed. */
	isPending: boolean;
}

// The open menu failed to render, for example because its live read failed (A-4). Closing it leads back to
// the page, which still works
export const BrokenMenu = ({ titleId, onRetry, onClose, isPending }: BrokenMenuProps) => {
	return (
		<Fieldset disabled={isPending}>
			<Stack>
				<h2 className="heading" id={titleId}>
					Something went wrong
				</h2>
				<Text>This dialog failed to load. If trying again doesn&apos;t help, reload the app.</Text>
				<Row>
					<Button text="Close" handler={onClose} />
					<Button primary text="Try again" handler={onRetry} />
				</Row>
			</Stack>
		</Fieldset>
	);
};
