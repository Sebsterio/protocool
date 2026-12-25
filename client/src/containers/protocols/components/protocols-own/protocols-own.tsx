import { useCommit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import { useState } from "react";

import { Button, Card, Cards, Text } from "@/components";
import { UnpublishDialog, useOwnPublished, useUnpublish } from "@/containers/own-published";

import "./protocols-own.scss";

/**
 * What the signed-in user has published, to unpublish it here too (P-36): the private protocol may be gone, and copies from
 * before updates don't say which it was. Nothing while there is none, or when it can't be loaded.
 */
const ProtocolsOwn = () => {
	const { own } = useOwnPublished();
	const unpublish = useUnpublish();
	const { openModal } = useModal();
	const { isPending, commit } = useCommit();
	const [isOpen, setOpen] = useState(false);
	const [askingId, setAskingId] = useState<string | null>(null);
	if (!own?.published.length) return null;
	const { published, max } = own;
	// Gone once it is unpublished, or when it was changed meanwhile, which gives it another id
	const asking = published.find(({ id }) => id === askingId);

	return (
		<>
			<button
				type="button"
				className="button button--outlined protocols-own__toggle"
				aria-expanded={isOpen}
				onClick={() => setOpen(!isOpen)}
			>
				Published by you ({max === null ? published.length : `${published.length} of ${max}`})
			</button>
			{isOpen && (
				<Cards columns={2}>
					{published.map((protocol) => (
						<Card key={protocol.id} label={`${protocol.name}, published by you`}>
							<div className="protocols-own__card">
								<div className="protocols-own__title">
									<h3>{protocol.name}</h3>
									<Text secondary>
										Published {new Date(protocol.publishedAt).toDateString()}
										{protocol.updatedAt &&
											`, updated ${new Date(protocol.updatedAt).toDateString()}`}
									</Text>
								</div>
								<Button
									outlined
									text="View"
									handler={() => openModal({ mode: "protocol", summary: protocol })}
								/>
								<Button outlined text="Unpublish" handler={() => setAskingId(protocol.id)} />
							</div>
						</Card>
					))}
				</Cards>
			)}
			{asking && (
				<UnpublishDialog
					name={asking.name}
					isPending={isPending}
					onCancel={() => setAskingId(null)}
					unpublish={() => commit(() => unpublish(asking.id))}
				/>
			)}
		</>
	);
};

export default ProtocolsOwn;
