import { formatDay, formatWeekday } from "@/utils/date";

import type { DayState, Streak as StreakData } from "../statistics.utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const STATE_NAMES: Record<DayState, string> = {
	trained: "trained",
	recovering: "recovering",
	none: "neither",
	future: "not yet",
};
const LEGEND: [DayState, string][] = [
	["trained", "Trained"],
	["recovering", "Recovering"],
	["none", "Neither, streak ends"],
];

const daysText = (days: number) => (days === 1 ? "day" : "days");

interface StreakProps {
	streak: StreakData;
	today: string;
}

// The streak and its calendar (S-3)
export const Streak = ({ streak: { current, longest, calendar }, today }: StreakProps) => (
	<section className="statistics__section" aria-labelledby="statistics-streak">
		<h3 id="statistics-streak">Streak</h3>
		<p className="statistics__readout">
			<span className="statistics__value statistics__value--large">{current?.days ?? 0}</span>
			<span>
				{daysText(current?.days ?? 0)}
				{current && `, since ${formatDay(current.from, today)}`}
			</span>
		</p>
		{longest && (
			<p className="statistics__note">
				Longest: {longest.days} {daysText(longest.days)}, {formatDay(longest.from, today)}
				{longest.days > 1 && ` to ${formatDay(longest.to, today)}`}
			</p>
		)}
		<div className="calendar">
			{WEEKDAYS.map((name) => (
				<div key={name} className="calendar__weekday" aria-hidden="true">
					{name}
				</div>
			))}
			{calendar.map(({ date, state }) => (
				<div
					key={date}
					role="img"
					aria-label={`${formatWeekday(date)}: ${STATE_NAMES[state]}${date === today ? ", today" : ""}`}
					className={`calendar__day calendar__day--${state}${date === today ? " calendar__day--today" : ""}`}
				>
					{Number(date.slice(-2))}
				</div>
			))}
		</div>
		<ul className="calendar__legend">
			{LEGEND.map(([state, name]) => (
				<li key={state}>
					<span className={`calendar__key calendar__day--${state}`} />
					{name}
				</li>
			))}
		</ul>
	</section>
);
