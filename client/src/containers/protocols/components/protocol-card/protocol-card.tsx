import type { SavedProtocol } from "@/data/protocols";
import { STARTER_PROTOCOL_ID } from "@/data/starter-protocol";
import type { ProtocolSummary } from "@app/shared";
import type { Ref } from "react";

import { Button, Card, IconTile, Text } from "@/components";
import { useIconSet } from "@/containers/icon-set";

import { CardDescription } from "./card-description";

import "./protocol-card.scss";

/** Delete of the only saved protocol brings the starter back, so it reads Reset, as does the starter (P-7). */
export const isReset = (id: string, protocolsLength?: number) =>
	id === STARTER_PROTOCOL_ID || protocolsLength === 1;

/** What the list passes to a card. */
export interface ProtocolCardParentProps {
	protocol: SavedProtocol | ProtocolSummary;
	isFetched?: boolean;
	protocolsLength?: number;
	/** The View button of a library card. */
	viewRef?: Ref<HTMLButtonElement>;
	open: () => void;
}

interface ProtocolCardProps extends ProtocolCardParentProps {
	isSaved: boolean;
	isActivated: boolean;
	activate: () => void;
	remove: () => void;
	duplicate: () => void;
}

export const ProtocolCard = ({
	// parent
	protocol,
	isFetched,
	protocolsLength,
	viewRef,
	open,
	// from the container
	isSaved,
	isActivated,
	activate,
	remove,
	duplicate,
}: ProtocolCardProps) => {
	const { id, name } = protocol;
	const author = "author" in protocol ? protocol.author : undefined;
	const targets: { id?: string; name: string; icon: string }[] = protocol.targets.filter(
		(target) => !("hidden" in target && target.hidden)
	);

	const iconSet = useIconSet(targets.map(({ icon }) => icon));

	const reset = isReset(id, protocolsLength);

	return (
		<Card label={name} highlight={isActivated} greyedOut={isFetched && (isSaved || isActivated)}>
			<div className="protocol-card__header">
				<div className="protocol-card__title">
					<h3 className="protocol-card__name">{name}</h3>
					{author && <Text secondary>{author}</Text>}
				</div>
				{isFetched ? (
					<Button outlined text="View" handler={open} ref={viewRef} />
				) : (
					<Button
						outlined
						active={isActivated}
						text={isActivated ? "Active" : "Activate"}
						handler={activate}
						disabled={isActivated}
					/>
				)}
			</div>

			{!isFetched && "description" in protocol && !!protocol.description.trim() && (
				<CardDescription key={protocol.description} name={name} text={protocol.description} />
			)}
			{!!targets.length && (
				<div
					className="protocol-card__targets"
					role="img"
					aria-label={`Targets: ${targets.map((target) => target.name).join(", ")}`}
				>
					{targets.map((target, i) => (
						<IconTile
							key={target.id ?? i}
							icon={target.icon ? iconSet.get(target.icon) : undefined}
							name={target.name}
						/>
					))}
				</div>
			)}

			{!isFetched && (
				<div className="protocol-card__actions">
					<Button plain glyph="edit" text="Edit" handler={open} />
					<Button plain glyph="duplicate" text="Duplicate" handler={duplicate} />
					<Button plain glyph="clear" text={reset ? "Reset" : "Delete"} handler={remove} />
				</div>
			)}
		</Card>
	);
};

export default ProtocolCard;
