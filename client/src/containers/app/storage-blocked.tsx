/** In place of the app when the browser lets it store nothing (A-4). It looks like the message in index.html. */
const StorageBlocked = () => (
	<main className="start-problem">
		<h1>Protocool can't store data here</h1>
		<p>
			The app keeps your workouts in this browser, and the browser doesn't allow it. Allow cookies
			and site data for this site, or turn off Lockdown Mode for it, and try again.
		</p>
		<a href="/">Try again</a>
	</main>
);

export default StorageBlocked;
