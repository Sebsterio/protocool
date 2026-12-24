import { Suspense, lazy } from "react";
import type { ComponentType } from "react";

import Spinner from "../spinner";

type LoadPage = () => Promise<{ default: ComponentType }>;

/**
 * A page whose code is loaded when it is first opened (ADR 0031). While it loads a spinner shows; when that fails the
 * route's error boundary does. React keeps a failed load for good, so a new one is prepared for its "Try again".
 */
export function lazyPage(load: LoadPage): ComponentType {
	const prepare = () =>
		lazy(() =>
			load().catch((error: unknown) => {
				Page = prepare();
				throw error;
			})
		);
	let Page = prepare();
	return () => (
		<Suspense fallback={<Spinner />}>
			<Page />
		</Suspense>
	);
}
