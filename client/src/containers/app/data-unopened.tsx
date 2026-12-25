import AppUpdate from "@/containers/app-update";

/**
 * In place of the app when the browser doesn't open its database (A-4). It looks like the message in index.html. A new
 * version may be what helps, so it is offered here too (A-17).
 */
const DataUnopened = ({ error }: { error: unknown }) => (
	<>
		<AppUpdate />
		<main className="start-problem" tabIndex={-1}>
			<h1>Protocool can't open its data</h1>
			<p>The app keeps your workouts in this browser, and the browser didn't let it open them.</p>
			<p>
				Allow cookies and site data for this site, or turn off Lockdown Mode for it. If they are
				allowed, restart the browser. Then try again.
			</p>
			{/* Dexie adds the browser's own error in a second line */}
			{error instanceof Error && <p>The reason: {error.message.split("\n")[0]}</p>}
			<a href="/">Try again</a>
		</main>
	</>
);

export default DataUnopened;
