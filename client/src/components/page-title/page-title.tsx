import { useEffect } from "react";

/** Names the page in the browser's tab, its history and to screen readers (A-28). Every page renders one. */
export const PageTitle = ({ text }: { text: string }) => {
	useEffect(() => {
		document.title = `${text} · Protocool`;
	}, [text]);
	return null;
};
