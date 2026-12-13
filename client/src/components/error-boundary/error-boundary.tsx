import { Component } from "react";
import type { ReactNode } from "react";

interface ErrorBoundaryProps {
	children?: ReactNode;
	/** What shows instead of the children after a render error; `retry` renders them again, from scratch. */
	fallback: (retry: () => void) => ReactNode;
	/** A change resets the boundary. */
	resetKey?: string;
}

interface ErrorBoundaryState {
	hasError: boolean;
}

/** Catches an error thrown while its children render, a failed live read included (A-4; ADR 0034, section 5). */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
	state: ErrorBoundaryState = { hasError: false };

	static getDerivedStateFromError(): ErrorBoundaryState {
		return { hasError: true };
	}

	componentDidUpdate(prevProps: ErrorBoundaryProps) {
		if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) this.retry();
	}

	retry = () => this.setState({ hasError: false });

	render() {
		return this.state.hasError ? this.props.fallback(this.retry) : this.props.children;
	}
}
