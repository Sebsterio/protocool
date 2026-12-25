import { listSummaries } from "@/api/library";
import { queryClient } from "@/api/query-client";
import { useErrorAlert } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import { LIBRARY_PAGE } from "@app/shared";
import type { ProtocolSummary } from "@app/shared";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { refreshLibrary } from "@/containers/own-published";

import ProtocolsListFetched from "./protocols-list-fetched";

// The page after the ones shown so far. It asks for one more than the list shows, which tells whether any are left (P-9)
const getPage = (shown: ProtocolSummary[]) => {
	const last = shown.at(-1);
	return listSummaries({
		limit: LIBRARY_PAGE + 1,
		...(last && { before: last.publishedAt, beforeId: last.id }),
	});
};
const pageOf = (answer: ProtocolSummary[]) => answer.slice(0, LIBRARY_PAGE);
const NONE: ProtocolSummary[] = [];

// The public library: one request when the list opens; "More" asks for the next page.
const ProtocolsListFetchedContainer = () => {
	const { openModal } = useModal();
	const { data, error, isFetching, hasNextPage, fetchNextPage } = useInfiniteQuery(
		{
			queryKey: ["library"],
			// Offline it fails at once, with an error (P-11). By default it would wait without a word
			networkMode: "always",
			queryFn: ({ pageParam }) => getPage(pageParam),
			initialPageParam: NONE,
			getNextPageParam: (answer) => (answer.length > LIBRARY_PAGE ? pageOf(answer) : null),
		},
		queryClient
	);

	// "Try again" stays while it tries, and so does the focus on it
	const [isRetried, setRetried] = useState(false);
	const tryAgain = () => {
		setRetried(true);
		void refreshLibrary(); // also what the user has published, which failed with it
	};

	// Not the error of an earlier visit, which stays until this visit's request has ended
	useErrorAlert(isFetching ? null : error);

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
