import { useCommit } from "@/contexts/alert";
import { dismissWelcome, useWelcome } from "@/data/welcome";
import { useEffect, useRef } from "react";
import { Link } from "react-router";

import { Button } from "@/components";
import { PRIVATE_PROTOCOLS_PATH } from "@/routes/paths";
import { announce } from "@/utils/announce";

import "./welcome-toast.scss";

export function WelcomeToast({ blocked }: { blocked: boolean }) {
	const visible = useWelcome() && !blocked;
	const { commit, isPending } = useCommit();
	const message = useRef<HTMLDivElement>(null);
	const announced = useRef(false);
	useEffect(() => {
		if (visible && message.current && !announced.current) {
			announce(message.current.innerText ?? message.current.textContent);
			announced.current = true;
		}
	}, [visible]);
	if (!visible) return null;
	return (
		<div className="toast welcome-toast">
			<div className="toast__text" ref={message}>
				<strong>Welcome to Protocool!</strong>
				<div>
					Go to <Link to="/settings">Settings</Link> to choose male or female icons and customize
					your experience.
				</div>
				<div>
					Go to <Link to={PRIVATE_PROTOCOLS_PATH}>Protocols</Link> to customize your training or
					download new ones.
				</div>
			</div>
			<Button
				compact
				glyph="cross"
				aria-label="Dismiss"
				busy={isPending}
				handler={() => commit(dismissWelcome)}
			/>
		</div>
	);
}
