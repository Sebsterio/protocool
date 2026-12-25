import AppUpdate from "@/containers/app-update";

/**
 * In place of the app while the browser doesn't open its database (A-4), mostly because a suspended tab still holds it in
 * an old version (data/release.ts). The app follows by itself. It looks like the message in index.html.
 */
const DataWaiting = () => (
	<>
		<AppUpdate />
		<main className="start-problem" tabIndex={-1}>
			<div role="alert">
				<h1>Close Protocool's other tabs</h1>
				<p>
					Protocool is waiting for its data. Another tab, or the installed app, is probably still
					using it in an older version.
				</p>
				<p>
					Close them all, and Protocool opens here by itself. If it doesn't, restart the browser.
				</p>
				<p>Don't clear the site's data: that deletes workouts that haven't been synced.</p>
			</div>
			<a href="/">Try again</a>
		</main>
	</>
);

export default DataWaiting;
