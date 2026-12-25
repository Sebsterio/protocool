import { useStatistics } from "@/data/statistics";

import { PageTitle, Spinner } from "@/components";
import { useToday } from "@/containers/tracker/use-today";

import StatisticsPage from "./statistics.page";

const StatisticsContainer = () => {
	const data = useStatistics();
	const today = useToday();
	return (
		<>
			<PageTitle text="Statistics" />
			{data ? <StatisticsPage data={data} today={today} /> : <Spinner />}
		</>
	);
};

export default StatisticsContainer;
