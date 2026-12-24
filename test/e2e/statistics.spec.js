import { expect, test } from "./fixtures.js";
import { StatisticsPage } from "./pages/statistics.js";

for (const width of [360, 1280]) {
	test(`S-5, S-6: pointing at a bar or a point shows that day, also when every day has the same value (${width} px)`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		const statistics = new StatisticsPage(page);
		await statistics.openTrainedDaily();
		await statistics.expectStreak(56);
		expect(await statistics.marksNotPicked("Volume per day")).toEqual([]);
		expect(await statistics.marksNotPicked("Highest per day")).toEqual([]);
	});
}
