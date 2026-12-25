import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { Button, ErrorBoundary, Heading, Page, PageTitle, Stack, Text } from "@/components";

type Fallback = (retry: () => void) => ReactNode;

const pageFallback: Fallback = (retry) => (
	<Page>
		<PageTitle text="Something went wrong" />
		<Stack>
			<Heading text="Something went wrong" />
			<Text>This page failed to load. If trying again doesn't help, reload the app.</Text>
			<Button primary text="Try again" handler={retry} />
			<Link to="/">Go to the tracker</Link>
		</Stack>
	</Page>
);

interface RouteErrorBoundaryProps {
	children?: ReactNode;
	/** The router location key: a change resets the boundary. */
	resetKey: string;
	/** What shows after an error; by default, a whole page. */
	fallback?: Fallback;
}

// Declarative mode has no `errorElement`, so each top-level route wraps its element in this boundary, and so does each
// part of the app shell. A render error shows a recoverable message instead of a blank app; "Try again" and any
// navigation reset it.
export const RouteErrorBoundary = ({
	fallback = pageFallback,
	...props
}: RouteErrorBoundaryProps) => <ErrorBoundary fallback={fallback} {...props} />;

// Resets on location change
export const Guarded = (props: Omit<RouteErrorBoundaryProps, "resetKey">) => {
	const { key } = useLocation();
	return <RouteErrorBoundary resetKey={key} {...props} />;
};
