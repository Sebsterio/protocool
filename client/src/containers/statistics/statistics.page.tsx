import type { StatisticsData } from "@/data/statistics";
import { useMemo } from "react";

import { Heading, Page, PageTitle } from "@/components";

import { ByTarget } from "./components/by-target";
import { PlansCompleted } from "./components/plans-completed";
import { Streak } from "./components/streak";
import { entriesOfProtocol, getPlansCompleted, getStreak } from "./statistics.utils";

import "./statistics.scss";

interface StatisticsPageProps {
	data: StatisticsData;
	today: string;
}

const StatisticsPage = ({ data, today }: StatisticsPageProps) => {
	const { streak, plans } = useMemo(() => {
		const entries = entriesOfProtocol(data);
		return { streak: getStreak(entries, today), plans: getPlansCompleted(entries, today) };
	}, [data, today]);

	return (
		<Page wide>
			<PageTitle text="Statistics" />
			<Heading>Statistics</Heading>
			<div className="statistics__row">
				<Streak streak={streak} today={today} />
				<PlansCompleted plans={plans} />
			</div>
			<ByTarget data={data} today={today} />
		</Page>
	);
};

export default StatisticsPage;
