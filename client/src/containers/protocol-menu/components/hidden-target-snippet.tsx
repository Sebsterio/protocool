import type { Target } from "@/data/protocol-targets";

import { Button, Col, Icon, Row, Snippet } from "@/components";

import { getTargetIcon } from "@/assets/icons/target-icons";

interface HiddenTargetSnippetProps {
	target: Target;
	onShow: () => void;
	onEdit: () => void;
	onDelete: () => void;
}

// A hidden target in the editor's Hidden section: Show returns it to the end of the list with its history; Edit and
// Delete work as in the list, and the target stays hidden (P-20, P-22). Each button is named for its target.
export const HiddenTargetSnippet = ({
	target,
	onShow,
	onEdit,
	onDelete,
}: HiddenTargetSnippetProps) => (
	<Snippet>
		<Col firstChildDominant>
			{target.icon && <Icon {...getTargetIcon(target.icon)} />}
			<Row center>{target.name}</Row>
		</Col>

		<Col>
			<Button handler={onShow} text="Show" label={`Show ${target.name}`} />
			<Button handler={onEdit} text="Edit" label={`Edit ${target.name}`} />
			<Button handler={onDelete} text="Delete" label={`Delete ${target.name}`} />
		</Col>
	</Snippet>
);
