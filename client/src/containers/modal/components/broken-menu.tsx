import { useEffect, useState } from "react";
import { useLocation } from "react-router";

import { Button, Fieldset, Row, Stack, Text } from "@/components";

interface BrokenMenuProps {
	/** The heading's id, which names the dialog. */
	titleId: string;
	onRetry: () => void;
	onClose: () => void;
	/** A write is under way: the dialog can't be closed until it has committed or failed. */
	isPending: boolean;
}

// The open menu failed to render, for example because its live read failed (A-4). The page behind it still works
export const BrokenMenu = ({ titleId, onRetry, onClose, isPending }: BrokenMenuProps) => {
	// Going to another page clears the error (A-4), and with it the menu, which belongs to the page it was opened on
	const { key } = useLocation();
	const [brokenOn] = useState(key);
	useEffect(() => {
		if (key !== brokenOn) onClose();
	}, [key, brokenOn, onClose]);

	return (
		<Fieldset disabled={isPending}>
			<Stack>
				<h2 className="heading" id={titleId}>
					Something went wrong
				</h2>
				<Text>This dialog failed to load.</Text>
				<Row>
					<Button text="Close" handler={onClose} />
					<Button text="Try again" handler={onRetry} />
				</Row>
			</Stack>
		</Fieldset>
	);
};
