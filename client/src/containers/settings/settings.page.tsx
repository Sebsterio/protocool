import { Link } from "react-router";

import { Heading, Page, PageTitle } from "@/components";
import { PRIVACY_PATH } from "@/routes/paths";
import { APP_VERSION } from "@/utils/version";

import { Settings } from "./settings.container";

const SettingsPage = () => (
	<Page wide>
		<PageTitle text="Settings" />
		<Heading>Settings</Heading>
		<Settings />
		<p className="settings-version">
			<Link to={PRIVACY_PATH}>Privacy policy</Link>
		</p>
		<p className="settings-version">Version {APP_VERSION}</p>
	</Page>
);

export default SettingsPage;
