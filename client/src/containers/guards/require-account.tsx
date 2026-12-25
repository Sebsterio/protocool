import { useAuth } from "@/contexts/auth";
import { Link, Outlet } from "react-router";

import { Heading, Page, PageTitle, Stack, Text } from "@/components";

// Account guard (layout route): the child routes need a signed-in account; otherwise a short message links to /account.
const RequireAccount = () => {
	const { user } = useAuth();
	if (user) return <Outlet />;
	return (
		<Page>
			<PageTitle text="Account required" />
			<Stack>
				<Heading text="Account required" />
				<Text>Sign in to use this page.</Text>
				<Link to="/account">Go to the account page</Link>
			</Stack>
		</Page>
	);
};

export default RequireAccount;
