import type { SavedProtocol } from "@/data/protocols";
import { useNavigate, useParams } from "react-router";

import { Button, Heading, Menu, Page, Row, Stack } from "@/components";
import NotFound from "@/containers/not-found";
import { PRIVATE_PROTOCOLS_PATH, PUBLIC_PROTOCOLS_PATH, protocolEditPath } from "@/routes/paths";

import { ProtocolsListFetched, ProtocolsListSaved } from "./components";

const ProtocolsPage = ({ clearError }: { clearError: () => void }) => {
	const { list } = useParams();
	const navigate = useNavigate();

	if (list !== "private" && list !== "public") return <NotFound />;

	const openPrivateList = () => {
		clearError();
		navigate(PRIVATE_PROTOCOLS_PATH, { replace: true });
	};

	const openPublicList = () => {
		clearError();
		navigate(PUBLIC_PROTOCOLS_PATH, { replace: true });
	};

	const editProtocol = (protocol: SavedProtocol) => {
		clearError();
		navigate(protocolEditPath(protocol.id));
	};

	const menuHeader = (
		<Stack>
			<Heading text="Protocols Page" />
			<Row>
				<Button
					text="Private"
					handler={openPrivateList}
					active={list === "private"}
					disabled={list === "private"}
				/>
				<Button
					text="Public"
					handler={openPublicList}
					active={list === "public"}
					disabled={list === "public"}
				/>
			</Row>
		</Stack>
	);

	return (
		<Page>
			<Menu header={menuHeader}>
				{list === "private" && <ProtocolsListSaved editProtocol={editProtocol} />}
				{list === "public" && <ProtocolsListFetched />}
			</Menu>
		</Page>
	);
};

export default ProtocolsPage;
