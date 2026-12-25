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
 * What the signed-in user has in the library, and how many they may have (P-36). Undefined until it has loaded, and when it
 * can't be loaded: nothing waits for it.
 */
export function useOwnPublished() {
	const { user, forAccount } = useAuth();
	const { data } = useQuery(
		{
			queryKey: [...MINE, user?.id],
			queryFn: () => forAccount(listOwnPublished),
			networkMode: "always",
			enabled: !!user,
		},
		queryClient
	);
	return data;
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
