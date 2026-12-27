import { useNavigate } from "react-router";

import { Button, Heading, Page, PageTitle, Stack } from "@/components";

import "./privacy.scss";

// The privacy policy (A-39). It has to say what the service does, so change it together with that. Where each fact comes
// from: the cookies and the counts of attempts, server/sign-in-limit.ts and server/auth.ts; what a deletion removes,
// server/owner.ts; the logs, server/logger.ts; how long backups stay, scripts/setup-gcp.sh; the emails, server/email.ts.
const UPDATED = "27 December 2026";
const CONTACT = "privacy@protocool.online";

const PrivacyPage = () => {
	const navigate = useNavigate();
	return (
		<Page wide>
			<PageTitle text="Privacy policy" />
			<Stack>
				<Heading text="Privacy policy" />
				<article className="privacy">
					<p>Last changed on {UPDATED}.</p>
					<p>
						Protocool is a workout tracker made and run by Sebastian Rosloniec, who is responsible
						for your data (the "controller"). Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>{" "}
						with any question or request.
					</p>
					<p>
						In short: without an account, what you enter stays on your device. With an account,
						there is a copy on the server, so that your devices can share it. There are no ads, no
						analytics and no tracking, and your data isn't sold.
					</p>

					<h3>Without an account</h3>
					<p>
						As a guest, your entries, protocols and settings are stored in your browser only. The
						entries and protocols go when you leave guest mode. Everything goes when you clear the
						browser's data for this site, or when the browser removes it itself. If you create an
						account or log in, your entries and protocols are sent to the server and join that
						account.
					</p>

					<h3>With an account</h3>
					<p>The server stores:</p>
					<ul>
						<li>
							your name, your email address, whether you have confirmed it, and when you created the
							account;
						</li>
						<li>your password as a hash, from which it can't be read;</li>
						<li>
							what you enter: protocols, targets, entries with their notes, and which protocol is
							your current one, each with the time of its last change and a random number for the
							device;
						</li>
						<li>
							your logins: when each began and ends. A login ends after 7 days without use, and is
							then deleted;
						</li>
						<li>when you last published protocols, to limit how many one account can publish.</li>
					</ul>
					<p>
						This is needed to give you the service that you signed up for. Theme and other settings
						of the device stay on the device. Your devices keep a copy of your data, so that the app
						works offline. Logging out deletes that copy. A login that ends in another way, for
						example with a new password, leaves it there.
					</p>

					<h3>What you publish</h3>
					<p>
						A protocol that you publish can be seen by anyone, with your account's name as its
						author. You can unpublish it, and deleting your account removes it too. Copies that
						other people have imported stay with them and keep your name. If you allowed it, they
						can publish their version, which names you as a source.
					</p>

					<h3>Emails</h3>
					<p>
						You get an email to confirm your address, and one with a link when you ask for a new
						password. There is no newsletter. For a new password, a hash of the link's secret is
						stored for an hour.
					</p>

					<h3>Protection against misuse</h3>
					<p>
						To slow down password guessing and mass sign-ups, the server counts attempts. This is in
						the legitimate interest of keeping accounts safe.
					</p>
					<ul>
						<li>
							Counts of wrong passwords, new accounts and emails are stored under a hash of the
							email or network address, and are deleted a day after the last attempt.
						</li>
						<li>
							Your IP address is stored with a count of your latest requests to log in, to manage
							your account, or to look up whether you are logged in, which the app also does when it
							opens without an account. It is needed for a minute at most, and is deleted when the
							app is used later, usually within a day.
						</li>
					</ul>

					<h3>Cookies</h3>
					<p>The app sets only cookies that it needs, and only when you use an account:</p>
					<ul>
						<li>
							<code>__Secure-better-auth.session_token</code> keeps you logged in. It lasts 7 days,
							is renewed while you use the app, and goes when you log out.
						</li>
						<li>
							<code>protocool.known-browser</code> marks a browser in which you have logged in, so
							that a stranger's wrong passwords don't lock you out there. It lasts 400 days and
							stays after you log out. A new password or the deletion of your account makes it
							useless.
						</li>
						<li>
							<code>protocool.sign-ups</code> limits how many accounts one browser can create. It
							holds a random number and lasts one day.
						</li>
					</ul>

					<h3>Logs and backups</h3>
					<p>
						The hosting logs each request with its address, time, IP address and browser, for 30
						days. The app's own log has no names, email addresses or entries. It names an account
						only when it is deleted or gets a new password: that line has the account's random id,
						so that a restored backup doesn't bring back the account or the old password. It stays
						for 30 days too.
					</p>
					<p>
						There is a backup of the database each day. Each is deleted after 30 days, so what is
						deleted from the database can stay in backups for that long.
					</p>

					<h3>Who processes the data</h3>
					<ul>
						<li>
							<strong>Google Cloud</strong> runs the app and keeps the backups, in Belgium. It also
							keeps the logs, which can be stored in another country.
						</li>
						<li>
							<strong>MongoDB Atlas</strong> runs the database, on Google Cloud in Belgium.
						</li>
						<li>
							<strong>Resend</strong> (Plus Five Five, Inc.) sends the emails. It keeps your address
							and the email for 30 days, in the United States, under the EU's standard contractual
							clauses and the EU-U.S. Data Privacy Framework.
						</li>
						<li>
							<strong>Cloudflare</strong> answers where the domain leads, and passes on the emails
							that you send to the address above.
						</li>
					</ul>
					<p>
						Some of these companies are based in the United States, or belong to one that is. Nobody
						else gets your data, unless the law requires it.
					</p>

					<h3>Deleting your account</h3>
					<p>
						"Delete account" on the Account page deletes your account at once, with everything it
						stores on the server and everything you published. Copies in backups, the logs, the
						emails at Resend and the counts against misuse follow after the times above. Your other
						devices keep their copy until you clear it there.
					</p>

					<h3>Your rights</h3>
					<p>
						You can ask for a copy of your data, have it corrected or deleted, take it elsewhere,
						and object to its use or have it restricted. Write to{" "}
						<a href={`mailto:${CONTACT}`}>{CONTACT}</a>, best from your account's email address,
						because you may be asked to show that the account is yours. You get an answer within a
						month. You can also complain to the data protection authority of your country.
					</p>

					<h3>Changes</h3>
					<p>
						When this policy changes, the new version is here with its date. Earlier versions are in
						the <a href="https://github.com/Sebsterio/protocool">public source code</a>.
					</p>
				</article>
				<Button text="Back to the app" handler={() => void navigate("/")} />
			</Stack>
		</Page>
	);
};

export default PrivacyPage;
