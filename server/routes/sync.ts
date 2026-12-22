import { sync as syncEndpoint } from "@app/shared";

import type { Route } from "../route.ts";
import { sync } from "../sync/sync.ts";

export function register(route: Route): void {
	route(syncEndpoint, ({ userId, body }) => sync(userId, body));
}
