import { useEffect, useRef } from "react";

import { announce } from "@/utils/announce";

let isLoaded = false;

/** Names the page in the browser's tab, its history and to screen readers (A-28). Every page renders one. */
export const PageTitle = ({ text }: { text: string }) => {
	useEffect(() => {
		document.title = `${text} · Protocool`;
	}, [text]);
	// A screen reader says the title of a page that the browser loads, but not of one that the app opens
	const opened = useRef(text);
	useEffect(() => {
		if (isLoaded) announce(opened.current);
		isLoaded = true;
	}, []);
	return null;
};
