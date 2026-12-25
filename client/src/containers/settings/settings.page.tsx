import { Heading, Page, PageTitle } from "@/components";
import { APP_VERSION } from "@/utils/version";

import { Settings } from "./settings.container";

const SettingsPage = () => (
	<Page wide>
		<PageTitle text="Settings" />
		<Heading>Settings</Heading>
		<Settings />
		<p className="settings-version">Version {APP_VERSION}</p>
	</Page>
);

export default SettingsPage;
