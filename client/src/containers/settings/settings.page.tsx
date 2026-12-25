import { Heading, Page, PageTitle } from "@/components";

import { Settings } from "./settings.container";

const SettingsPage = () => (
	<Page wide>
		<PageTitle text="Settings" />
		<Heading>Settings</Heading>
		<Settings />
	</Page>
);

export default SettingsPage;
