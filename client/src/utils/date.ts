const getDateInfo = (sourceDate: string | number | Date, offset: number) => {
	const date = new Date(sourceDate);
	date.setDate(date.getDate() + offset);
	const dateStr = date.toDateString();
	const dateArr = dateStr.split(" ");
	const weekDay = dateArr[0];
	const monthDay = dateArr[2];

	return { dateStr, weekDay, monthDay, date: toLocalDate(date) };
};

export default getDateInfo;

/** The user's local calendar date as `YYYY-MM-DD` (an entry's date; not UTC, not `toDateString()`). */
export const toLocalDate = (date: Date): string =>
	`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** Local midnight of a `YYYY-MM-DD` date. */
export const fromLocalDate = (localDate: string): Date => {
	const [year = 0, month = 1, day = 1] = localDate.split("-").map(Number);
	return new Date(year, month - 1, day);
};

/** The date `days` days after a `YYYY-MM-DD` date, or before it when negative. */
export const addDays = (localDate: string, days: number): string => {
	const date = fromLocalDate(localDate);
	date.setDate(date.getDate() + days);
	return toLocalDate(date);
};

/** Whole days from one `YYYY-MM-DD` date to another; negative when the second is earlier. */
export const daysBetween = (from: string, to: string): number =>
	// Rounded: a day on which the clocks change is an hour longer or shorter
	Math.round((fromLocalDate(to).getTime() - fromLocalDate(from).getTime()) / 86_400_000);
