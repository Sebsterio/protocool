/** In place of the app when the browser doesn't open its database (A-4). It looks like the message in index.html. */
const DataUnopened = ({ error }: { error: unknown }) => (
	<main className="start-problem">
		<h1>Protocool can't open its data</h1>
		<p>The app keeps your workouts in this browser, and the browser didn't let it open them.</p>
		<p>
			Allow cookies and site data for this site, or turn off Lockdown Mode for it. If they are
			allowed, restart the browser. Then try again.
		</p>
		{error instanceof Error && <p>The browser says: {error.message}</p>}
		<a href="/">Try again</a>
	</main>
);

export default DataUnopened;
