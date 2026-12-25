import { listOwnPublished, unpublish } from "@/api/library";
import { queryClient } from "@/api/query-client";
import { useAuth } from "@/contexts/auth";
import type { OwnPublished } from "@app/shared";
import { useQuery } from "@tanstack/react-query";

const MINE = ["library", "mine"];
interface Mine {
	published: OwnPublished[];
	max: number | null;
}

/** After anything that changed the library, or may have: the pages that show it ask again. */
export const refreshLibrary = () => queryClient.invalidateQueries({ queryKey: ["library"] });

/**
 * What the signed-in user has in the library, and how many they may have (P-36). `own` is undefined while that isn't known:
 * until it has loaded, and when it can't be loaded. It can also be out of date, after a change on another device or a failed
 * refresh, so `load` asks again before a step that depends on it, and throws when that fails.
 */
export function useOwnPublished() {
	const { user, forAccount } = useAuth();
	const { data, dataUpdatedAt, refetch } = useQuery(
		{
			queryKey: [...MINE, user?.id],
			queryFn: () => forAccount(listOwnPublished),
			networkMode: "always",
			refetchOnReconnect: true,
			enabled: !!user,
		},
		queryClient
	);
	const load = () => refetch({ throwOnError: true, cancelRefetch: false });
	return { own: data, updatedAt: dataUpdatedAt, load };
}

/** Takes one of the user's protocols out of the library. When that fails, the copy may have changed, so the pages ask again too. */
export function useUnpublish() {
	const { forAccount } = useAuth();
	return async (id: string) => {
		try {
			await forAccount((account) => unpublish(account, id));
			// At once, so that nothing offers to unpublish it again
			queryClient.setQueriesData<Mine>(
				{ queryKey: MINE },
				(mine) => mine && { ...mine, published: mine.published.filter((copy) => copy.id !== id) }
			);
		} finally {
			void refreshLibrary();
		}
	};
}
