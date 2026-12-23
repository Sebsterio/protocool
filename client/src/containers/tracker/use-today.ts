import { useEffect, useState } from "react";

import { toLocalDate } from "@/utils/date";

const CHECK_MS = 60_000;

/**
 * Today's local date. After midnight it changes when the user comes back to the app, or within a minute, and not with a
 * render: a click on a cell causes one, which would move the days away from under the pointer (T-2).
 */
export const useToday = () => {
	const [today, setToday] = useState(() => toLocalDate(new Date()));
	useEffect(() => {
		const update = () => setToday(toLocalDate(new Date()));
		const interval = setInterval(update, CHECK_MS);
		document.addEventListener("visibilitychange", update);
		return () => {
			clearInterval(interval);
			document.removeEventListener("visibilitychange", update);
		};
	}, []);
	return today;
};
