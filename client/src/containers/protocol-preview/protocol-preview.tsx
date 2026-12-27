import type { ProtocolSummary, PublicProtocol } from "@app/shared";
import { useLayoutEffect, useRef, useState } from "react";

import {
	Button,
	Fieldset,
	Heading,
	Menu,
	Row,
	Separator,
	Spinner,
	Stack,
	Text,
} from "@/components";
import { ProtocolDescription } from "@/containers/protocol-description";
import { ProtocolSources } from "@/containers/protocol-sources";

import { TargetPreview } from "./components";

interface ProtocolPreviewProps {
	summary: ProtocolSummary;
	/** Missing until it has loaded. */
	protocol: PublicProtocol | undefined;
	isLoading: boolean;
	tryAgain: () => void;
	isSaved: boolean;
	isActivated: boolean;
	/** A write is under way: the preview is blocked until it has committed or failed. */
	isPending: boolean;
	/** Saves the protocol, then closes the preview. */
	save: (protocol: PublicProtocol) => void;
	/** Saves the protocol if needed and makes it current, then goes to the Private list. */
	activate: (protocol: PublicProtocol | undefined) => void;
	closeModal: () => void;
}

const ProtocolPreview = ({
	// parent
	summary,
	protocol,
	isLoading,
	tryAgain,
	// state
	isSaved,
	isActivated,
	isPending,
	save,
	activate,
	closeModal,
}: ProtocolPreviewProps) => {
	const { name, author, publishedAt, updatedAt } = summary;
	const [hasFailed, setFailed] = useState(false);
	if (!protocol && !isLoading && !hasFailed) setFailed(true);
	// "Try again" goes once it has worked, and the focus with it
	const details = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (protocol && hasFailed && document.activeElement === document.body)
			details.current?.focus({ preventScroll: true });
	}, [protocol, hasFailed]);

	const menuHeader = <Heading small text={name}></Heading>;

	const menuFooter = (
		<Row>
			<Button text="Back" handler={closeModal} />
			<Button
				primary
				text={isSaved ? "Saved" : "Save"}
				handler={() => protocol && save(protocol)}
				disabled={!protocol || isSaved || isActivated}
			/>
			<Button
				text={isActivated ? "Activated" : "Activate"}
				handler={() => activate(protocol)}
				disabled={(!protocol && !isSaved) || isActivated}
			/>
		</Row>
	);

	return (
		<Fieldset disabled={isPending}>
			<Menu
				header={menuHeader}
				footer={menuFooter}
				contentLabel="Protocol details"
				contentRef={details}
			>
				<Stack>
					<Text size="small" secondary>
						By {author}, published {new Date(publishedAt).toDateString()}
						{updatedAt && `, updated ${new Date(updatedAt).toDateString()}`}
					</Text>
					{protocol ? (
						<>
							<ProtocolDescription text={protocol.description} />
							<ProtocolSources sources={protocol.sources} />

							<Separator text="Targets" />

							{protocol.targets.map((target) => (
								<TargetPreview target={target} key={target.id} />
							))}
						</>
					) : (
						<>
							{isLoading && <Spinner />}
							{/* It stays while it tries, and so does the focus on it */}
							{hasFailed && (
								<Button outlined text="Try again" busy={isLoading} handler={tryAgain} />
							)}
						</>
					)}
				</Stack>
			</Menu>
		</Fieldset>
	);
};

export default ProtocolPreview;
