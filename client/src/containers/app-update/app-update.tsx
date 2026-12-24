import { Button, Text } from "@/components";

import "./app-update.scss";

interface AppUpdateProps {
	isReady: boolean;
	reload: () => void;
	dismiss: () => void;
}

// A bar under the header. The status is always there, so that screen readers announce the text when it comes, and it
// isn't part of `data-page`, so that they do under an open dialog too
const AppUpdate = ({ isReady, reload, dismiss }: AppUpdateProps) => (
	<div className={isReady ? "app-update" : undefined}>
		<div role="status">{isReady && <Text>A new version of the app is ready.</Text>}</div>
		<div data-page className={isReady ? "app-update__buttons" : undefined}>
			{isReady && (
				<>
					<Button primary text="Reload" handler={reload} />
					<Button text="Later" handler={dismiss} />
				</>
			)}
		</div>
	</div>
);

export default AppUpdate;
