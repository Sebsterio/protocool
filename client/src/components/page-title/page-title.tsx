import { useEffect } from "react";

import { announce } from "@/utils/announce";

let isLoaded = false;

/** Names the page in the browser's tab, its history and to screen readers (A-28). Every page renders one. */
export const PageTitle = ({ text }: { text: string }) => {
	// A screen reader says the title of a page that the browser loads, but not of one that the app opens
	useEffect(() => {
		const title = `${text} · Protocool`;
		if (isLoaded && document.title !== title) announce(text);
		document.title = title;
		isLoaded = true;
	}, [text]);
	return null;
};
