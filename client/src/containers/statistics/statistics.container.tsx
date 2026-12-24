import { useStatistics } from "@/data/statistics";

import { Spinner } from "@/components";
import { useToday } from "@/containers/tracker/use-today";

import StatisticsPage from "./statistics.page";

const StatisticsContainer = () => {
	const data = useStatistics();
	const today = useToday();
	return data ? <StatisticsPage data={data} today={today} /> : <Spinner />;
};

export default StatisticsContainer;
