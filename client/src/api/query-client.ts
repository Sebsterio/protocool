// The public library is the only server data besides the sync; it is fetched when the Public list opens. The pages that use
// it pass this client to the query hooks: a provider at the root would put the library's code in the first download.
import { QueryClient, onlineManager } from "@tanstack/react-query";

export const queryClient = new QueryClient({
	defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
// What the provider would do: without it, a query with `refetchOnReconnect` doesn't hear of a new connection
queryClient.mount();
// It assumes a connection until it hears otherwise, so after an offline start it would miss the first one
onlineManager.setOnline(navigator.onLine);
