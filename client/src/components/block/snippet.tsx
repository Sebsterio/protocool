import type { ReactNode } from "react";

import "./snippet.scss";

/** An item of a plain list, with a line above every item but the first. */
export const Snippet = ({ children }: { children?: ReactNode }) => (
	<div className="snippet">{children}</div>
);

export default Snippet;
