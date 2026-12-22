import { call } from "@/api/call";
import { errorMessage, useAlert } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import { endpoints } from "@app/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import ProtocolsListFetched from "./protocols-list-fetched";

// The public library: one request when the list opens; "More" asks again.
const ProtocolsListFetchedContainer = () => {
	const { openModal } = useModal();
	const { showAlert } = useAlert();
	const { data, error, isFetching, refetch } = useQuery({
		queryKey: ["library"],
		queryFn: () => call(endpoints.listLibrary),
	});

	useEffect(() => {
		if (error) showAlert(errorMessage(error));
	}, [error, showAlert]);

	return (
		<ProtocolsListFetched
			protocols={data ?? []}
			downloading={isFetching}
			getProtocols={() => refetch()}
			openModal={openModal}
		/>
	);
};

export default ProtocolsListFetchedContainer;
