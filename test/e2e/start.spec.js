// What shows when the app can't start (A-4). The component tests have neither index.html nor a browser that refuses its
// storage.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";

const issue = "https://github.com/Sebsterio/protocool/issues/423";
const NOT_STARTED = "Protocool hasn't started yet";
const WAITING = "Close Protocool's other tabs";
const NO_STORAGE = "Protocool can't open its data";

for (const [what, refuse] of [
	["has no IndexedDB", () => Object.defineProperty(globalThis, "indexedDB", { value: undefined })],
	[
		"doesn't let the site store data",
		() => {
			// Chromium with site data blocked: the request fails later, with this name
			globalThis.IDBFactory.prototype.open = () => {
				const request = new EventTarget();
				request.error = new DOMException("The user denied permission", "UnknownError");
				setTimeout(() => {
					const event = new Event("error", { cancelable: true });
					request.dispatchEvent(event);
					request.onerror?.(event);
				});
				return request;
			};
		},
	],
	[
		"refuses IndexedDB",
		() => {
			globalThis.IDBFactory.prototype.open = () => {
				throw new DOMException("Denied", "SecurityError");
			};
		},
	],
]) {
	test.describe(() => {
		test.use({ allowConsole: [{ pattern: /IndexedDB|[Dd]enied|MissingAPI|UnknownError/, issue }] });

		test(`A-4: a browser that ${what} gets a message in place of the app`, async ({ page }) => {
			await page.addInitScript(refuse);
			await page.goto("/");
			const app = new App(page);
			await expect(app.startProblem(NO_STORAGE)).toBeInViewport();
			await expect(app.startProblem(NOT_STARTED)).toBeHidden();
		});
	});
}

test("A-4: the app starts when the browser refuses only localStorage", async ({ page }) => {
	await page.addInitScript(() => {
		Object.defineProperty(globalThis, "localStorage", {
			get() {
				throw new DOMException("Denied", "SecurityError");
			},
		});
	});
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).expectHeaderVisible();
});

test.describe(() => {
	test.use({
		// It would have the file, and requests that go through it can't be blocked
		serviceWorkers: "block",
		allowConsole: [{ pattern: /ERR_FAILED|Service Worker registration blocked/, issue }],
	});

	test("A-4: a message shows after a while when the app's code can't be loaded", async ({
		page,
	}) => {
		await page.route("**/assets/index-*.js", (route) => route.abort());
		await page.goto("/");
		const app = new App(page);
		await expect(app.startProblem(NOT_STARTED)).toBeHidden();
		await expect(app.startProblem(NOT_STARTED)).toBeInViewport({ timeout: 15_000 });
	});
});

test.describe(() => {
	test.use({ allowConsole: [{ pattern: /Upgrade .* blocked by other connection/, issue }] });

	test("A-4: a message shows while another tab keeps the database from opening, and then the app", async ({
		page,
		context,
	}) => {
		const other = await context.newPage();
		await other.goto("/robots.txt");
		// An old version of the app that doesn't let go. Dexie multiplies its versions by 10
		await other.evaluate(() =>
			new Promise((resolve, reject) => {
				const request = globalThis.indexedDB.open("protocool", 5);
				request.onsuccess = () => resolve((globalThis.held = request.result));
				request.onerror = () => reject(request.error);
			}).then(() => {})
		);
		await page.goto("/");
		const app = new App(page);
		await expect(app.startProblem(WAITING)).toBeInViewport({ timeout: 10_000 });
		await expect(app.startProblem(NOT_STARTED)).toBeHidden();
		await other.close();
		await new AccountPage(page).expectChoices();
		await expect(app.startProblem(WAITING)).toHaveCount(0);
	});
});
