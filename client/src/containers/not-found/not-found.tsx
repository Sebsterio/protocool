import { Link } from "react-router";

import { Heading, Page, PageTitle, Stack } from "@/components";

const NotFound = () => (
	<Page>
		<PageTitle text="Page not found" />
		<Stack>
			<Heading text="Page not found" />
			<Link to="/">Go to the tracker</Link>
		</Stack>
	</Page>
);

export default NotFound;
