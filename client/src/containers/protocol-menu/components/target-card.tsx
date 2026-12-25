import { useAppearance } from "@/data/appearance";
import type { Target } from "@/data/protocol-targets";
import type { ReactNode } from "react";

import { Button, Card, IconTile } from "@/components";

import { getTargetIcon } from "@/assets/icons/target-icons";

import "./target-card.scss";

interface CardFrameProps {
	target: Target;
	children: ReactNode;
}

// The buttons are beside the name where a phone has room for it, and otherwise under it, as on a wide screen (P-38)
const CardFrame = ({ target: { icon, name }, children }: CardFrameProps) => {
	const { targetIcons } = useAppearance();
	return (
		<Card label={name}>
			<div className="target-card">
				<IconTile large icon={icon ? getTargetIcon(icon, targetIcons) : undefined} name={name} />
				<h4 className="target-card__name">{name}</h4>
				<div className="target-card__actions">{children}</div>
			</div>
		</Card>
	);
};

interface TargetCardProps {
	target: Target;
	canDuplicate?: boolean;
	onEdit: () => void;
	onDuplicate: () => void;
	onDelete: () => void;
	onMove: (direction: "up" | "down") => void;
}

/** A target in the editor, with P-16's buttons. */
export const TargetCard = ({
	target,
	canDuplicate = true,
	onEdit,
	onDuplicate,
	onDelete,
	onMove,
}: TargetCardProps) => (
	<CardFrame target={target}>
		<Button iconOnly glyph="up" text="Up" handler={() => onMove("up")} />
		<Button iconOnly glyph="down" text="Down" handler={() => onMove("down")} />
		<Button iconOnly glyph="edit" text="Edit" handler={onEdit} />
		<Button
			iconOnly
			glyph="duplicate"
			text="Duplicate"
			handler={onDuplicate}
			disabled={!canDuplicate}
		/>
		<Button iconOnly glyph="clear" text="Delete" handler={onDelete} />
	</CardFrame>
);

interface HiddenTargetCardProps {
	target: Target;
	onShow: () => void;
	onEdit: () => void;
	onDelete: () => void;
}

// A hidden target in the editor's Hidden section: Show returns it to the end of the list with its history; Edit and
// Delete work as in the list, and the target stays hidden (P-20, P-22). Each button is named for its target.
export const HiddenTargetCard = ({ target, onShow, onEdit, onDelete }: HiddenTargetCardProps) => (
	<CardFrame target={target}>
		<Button plain text="Show" subject={target.name} handler={onShow} />
		<Button iconOnly glyph="edit" text="Edit" subject={target.name} handler={onEdit} />
		<Button iconOnly glyph="clear" text="Delete" subject={target.name} handler={onDelete} />
	</CardFrame>
);
