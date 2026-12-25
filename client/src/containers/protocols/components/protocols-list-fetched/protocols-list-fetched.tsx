import type { PageMenu } from "@/contexts/modal";
import type { ProtocolSummary } from "@app/shared";
import { useLayoutEffect, useRef, useState } from "react";

import { Button, Cards, Spinner, Stack } from "@/components";

import { ProtocolCard } from "../protocol-card";

interface ProtocolsListFetchedProps {
	protocols: ProtocolSummary[];
	downloading: boolean;
	/** Missing when none are left. */
	getMore: (() => void) | undefined;
	/** Only when nothing could be loaded. */
	tryAgain: (() => void) | undefined;
	openModal: (menu: PageMenu) => void;
}

const ProtocolsList = ({
	protocols,
	downloading,
	getMore,
	tryAgain,
	openModal,
}: ProtocolsListFetchedProps) => {
	// The card that More brings first takes the focus, unless the user has left the button meanwhile. After the last page
	// the button is gone, and the focus with it
	const [firstNew, setFirstNew] = useState<number | null>(null);
	const newView = useRef<HTMLButtonElement>(null);
	const more = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		const focused = document.activeElement;
		if (focused === document.body || focused === more.current)
			newView.current?.focus({ preventScroll: true });
	}, [firstNew, protocols.length]);
	const viewProtocol = (protocol: ProtocolSummary) =>
		openModal({ mode: "protocol", summary: protocol });

	return (
		<Stack compact>
			<Cards columns={2}>
				{protocols.map((protocol, i) => {
					return (
						<ProtocolCard
							isFetched
							key={protocol.id}
							protocol={protocol}
							viewRef={i === firstNew ? newView : undefined}
							open={() => viewProtocol(protocol)}
						/>
					);
				})}
			</Cards>

			{downloading && <Spinner />}
			{getMore && (
				<Button
					outlined
					text="More"
					busy={downloading}
					handler={() => {
						setFirstNew(protocols.length);
						getMore();
					}}
					ref={more}
				/>
			)}
			{tryAgain && <Button outlined text="Try again" busy={downloading} handler={tryAgain} />}
		</Stack>
	);
};

export default ProtocolsList;
