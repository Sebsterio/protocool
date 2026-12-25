import { listLibrary } from "@/api/library";
import { queryClient } from "@/api/query-client";
import { errorMessage, useAlert } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import { LIBRARY_PAGE, isFullLibraryPage } from "@app/shared";
import type { PublicProtocol } from "@app/shared";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import ProtocolsListFetched from "./protocols-list-fetched";

// The page after the ones shown so far. It asks for one more than the list shows, which tells whether any are left (P-9)
const getPage = (shown: PublicProtocol[]) => {
	const last = shown.at(-1);
	return listLibrary({
		limit: LIBRARY_PAGE + 1,
		...(last && { before: last.publishedAt, beforeId: last.id }),
	});
};
const pageOf = (answer: PublicProtocol[]) => answer.slice(0, LIBRARY_PAGE);
const NONE: PublicProtocol[] = [];

// The public library: one request when the list opens; "More" asks for the next page.
const ProtocolsListFetchedContainer = () => {
	const { openModal } = useModal();
	const { showAlert, clearAlert } = useAlert();
	const { data, error, isFetching, hasNextPage, fetchNextPage, refetch } = useInfiniteQuery(
		{
			queryKey: ["library"],
			// Offline it fails at once, with an error (P-11). By default it would wait without a word
			networkMode: "always",
			queryFn: ({ pageParam }) => getPage(pageParam),
			initialPageParam: NONE,
			getNextPageParam: (answer) =>
				answer.length > LIBRARY_PAGE || isFullLibraryPage(answer) ? pageOf(answer) : null,
		},
		queryClient
	);

	// "Try again" stays while it tries, and so does the focus on it
	const [isRetried, setRetried] = useState(false);
	const tryAgain = () => {
		setRetried(true);
		void refetch();
	};

	useEffect(() => {
		// Not the error of an earlier visit, which stays until this visit's request has ended
		if (!error || isFetching) return;
		const message = errorMessage(error);
		showAlert(message);
		// Trying again takes it away, so that a second failure is announced again
		return () => clearAlert(message);
	}, [error, isFetching, showAlert, clearAlert]);

	return (
		<ProtocolsListFetched
			protocols={data?.pages.flatMap(pageOf) ?? NONE}
			downloading={isFetching}
			getMore={hasNextPage ? () => fetchNextPage() : undefined}
			tryAgain={!data && (error || isRetried) ? tryAgain : undefined}
			openModal={openModal}
		/>
	);
};

export default ProtocolsListFetchedContainer;
