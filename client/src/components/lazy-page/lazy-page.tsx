import { Suspense, lazy, useState } from "react";
import type { ComponentType } from "react";

import Spinner from "../spinner";

type PageModule = { default: ComponentType };

type LazyPage = ComponentType & {
	/** Loads the code ahead of time. A failure is ignored: the page loads it again when it is opened. */
	preload: () => void;
};

/**
 * A page whose code is loaded apart from the app's (ADR 0031): with `preload`, or else when it is first opened. While it
 * loads a spinner shows; when that fails the route's error boundary does. React keeps a failed load for good, so a new
 * one is prepared for its "Try again".
 */
export function lazyPage(load: () => Promise<PageModule>): LazyPage {
	let loading: Promise<PageModule> | undefined;
	let loaded: ComponentType | undefined;
	const loadOnce = () =>
		(loading ??= load().then(
			(module) => {
				loaded = module.default;
				return module;
			},
			(error: unknown) => {
				loading = undefined;
				Suspending = lazy(loadOnce);
				throw error;
			}
		));
	let Suspending = lazy(loadOnce);

	const Page = () => {
		// React shows a fallback for at least 300 ms, so a page that is already here skips Suspense. Decided once: a
		// page that changed from one to the other would start over and lose its state.
		const [Loaded] = useState(() => loaded);
		if (Loaded) return <Loaded />;
		return (
			<Suspense fallback={<Spinner />}>
				<Suspending />
			</Suspense>
		);
	};
	return Object.assign(Page, { preload: () => void loadOnce().catch(() => {}) });
}
