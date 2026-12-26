import { Suspense, lazy, useState } from "react";
import type { ComponentType } from "react";

import Spinner from "../spinner";

type PageModule<P> = { default: ComponentType<P> };

type LazyPage<P> = ComponentType<P> & {
	/** Loads the code ahead of time. A failure is ignored: the page loads it again when it is opened. */
	preload: () => void;
};

/**
 * A page, or a dialog's content, whose code is loaded apart from the app's (ADR 0031): with `preload`, or else when it is
 * first opened. While it loads a spinner shows; when that fails the error boundary around it does. React keeps a failed
 * load for good, so a new one is prepared for its "Try again".
 */
export function lazyPage<P extends object = object>(
	load: () => Promise<PageModule<P>>
): LazyPage<P> {
	let loading: Promise<PageModule<P>> | undefined;
	let loaded: ComponentType<P> | undefined;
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

	const Page = (props: P) => {
		// React shows a fallback for at least 300 ms, so a page that is already here skips Suspense. Decided once: a
		// page that changed from one to the other would start over and lose its state.
		const [Loaded] = useState(() => loaded);
		if (Loaded) return <Loaded {...props} />;
		return (
			<Suspense fallback={<Spinner />}>
				<Suspending {...props} />
			</Suspense>
		);
	};
	return Object.assign(Page, { preload: () => void loadOnce().catch(() => {}) });
}
