import type { SavedProtocol } from "@/data/protocols";
import { useNavigate, useParams } from "react-router";

import { Button, Heading, Page, PageTitle, Stack } from "@/components";
import NotFound from "@/containers/not-found";
import { PRIVATE_PROTOCOLS_PATH, PUBLIC_PROTOCOLS_PATH, protocolEditPath } from "@/routes/paths";

import { ProtocolsListFetched, ProtocolsListSaved, ProtocolsOwn } from "./components";

import "./protocols.scss";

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

	return (
		<Page top>
			<PageTitle text={list === "private" ? "Private protocols" : "Public protocols"} />
			<Stack compact>
				<div className="protocols-header">
					<Heading text="Protocols" />
					<div className="protocols-header__lists" role="group" aria-label="Lists">
						<Button text="Private" handler={openPrivateList} pressed={list === "private"} />
						<Button text="Public" handler={openPublicList} pressed={list === "public"} />
					</div>
				</div>
				{list === "private" ? (
					<ProtocolsListSaved editProtocol={editProtocol} />
				) : (
					<>
						<ProtocolsOwn />
						<ProtocolsListFetched />
					</>
				)}
			</Stack>
		</Page>
	);
};

export default ProtocolsPage;
