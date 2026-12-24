import type { PublicProtocol } from "@app/shared";

import { Button, Fieldset, Heading, Menu, Row, Separator, Stack, Text } from "@/components";
import { ProtocolSources } from "@/containers/protocol-sources";

import { TargetPreview } from "./components";

interface ProtocolPreviewProps {
	protocol: PublicProtocol;
	isSaved: boolean;
	isActivated: boolean;
	/** A write is under way: the preview is blocked until it has committed or failed. */
	isPending: boolean;
	/** Saves the protocol, then closes the preview. */
	save: () => void;
	/** Saves the protocol if needed and makes it current, then goes to the Private list. */
	activate: () => void;
	closeModal: () => void;
}

const ProtocolPreview = ({
	// parent
	protocol,
	// state
	isSaved,
	isActivated,
	isPending,
	save,
	activate,
	closeModal,
}: ProtocolPreviewProps) => {
	const { name, description, targets, sources, author, publishedAt } = protocol;

	const menuHeader = <Heading small text={name}></Heading>;

	const menuFooter = (
		<Row>
			<Button text="Back" handler={closeModal} />
			<Button
				primary
				text={isSaved ? "Saved" : "Save"}
				handler={save}
				disabled={isSaved || isActivated}
			/>
			<Button
				text={isActivated ? "Activated" : "Activate"}
				handler={activate}
				disabled={isActivated}
			/>
		</Row>
	);

	return (
		<Fieldset disabled={isPending}>
			<Menu header={menuHeader} footer={menuFooter} contentLabel="Protocol details">
				<Stack>
					<Text size="small" secondary>
						By {author}, published {new Date(publishedAt).toDateString()}
					</Text>
					<Text>{description}</Text>
					<ProtocolSources sources={sources} />

					<Separator text="Targets" />

					{targets.map((target) => (
						<TargetPreview target={target} key={target.id} />
					))}
				</Stack>
			</Menu>
		</Fieldset>
	);
};

export default ProtocolPreview;
