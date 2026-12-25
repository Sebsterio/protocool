// Lighthouse in CI (the `lighthouse` job; ADR 0031), against a pull request's preview. Lighthouse emulates a phone on a slow
// connection by default. The reports stay in .lighthouseci/ and in the run's artifact: nothing is uploaded elsewhere.
//
// Usage: npm run client-build, start a server, then BASE_URL=http://localhost:5055 npm run test:lighthouse
const base = process.env.BASE_URL;
if (!base) throw new Error("Set BASE_URL to the app's address");

// The pages of the header's navigation, as a guest sees them
const PAGES = ["/", "/protocols", "/statistics", "/account", "/settings"];

// Each limit applies to the median of the runs, since one slow run says little
const limit = (options) => ["error", { ...options, aggregationMethod: "median-run" }];

module.exports = {
	ci: {
		collect: {
			url: PAGES.map((page) => new URL(page, base).href),
			numberOfRuns: 3,
			settings: { onlyCategories: ["performance", "accessibility", "best-practices"] },
		},
		assert: {
			assertions: {
				"categories:performance": limit({ minScore: 0.9 }),
				"categories:accessibility": limit({ minScore: 1 }),
				"categories:best-practices": limit({ minScore: 0.9 }),
				// "Good" in Google's Core Web Vitals
				"largest-contentful-paint": limit({ maxNumericValue: 2500 }),
				"cumulative-layout-shift": limit({ maxNumericValue: 0.1 }),
			},
		},
	},
};
