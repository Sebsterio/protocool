import { useState } from "react";
import type { ReactNode } from "react";

import { Button, Fieldset, Heading, Input, Stack, Text } from "@/components";

export type AuthFormMode = "login" | "register" | "update" | "connect" | "remove";

export interface AuthFormData {
	name: string;
	email: string;
	password: string;
	newPassword: string;
}

type Submit = (data: AuthFormData) => void;

export interface AuthFormProps {
	mode: AuthFormMode;
	goBack: () => void;
	/** An action is under way: it can't be sent again. */
	isPending: boolean;
	login: Submit;
	register: Submit;
	update: Submit;
	connect: Submit;
	remove: Submit;
}

const AuthForm = ({
	mode,
	goBack,
	isPending,
	login,
	register,
	update,
	connect,
	remove,
}: AuthFormProps) => {
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");

	// ---------------------- Render ----------------------

	const nameInput = (label: string) => (
		<Input
			type="text"
			name="name"
			autoComplete="name"
			label={label}
			value={name}
			handler={setName}
		/>
	);

	const emailInput = (label: string, autoComplete = "email") => (
		<Input
			type="email"
			name="email"
			autoComplete={autoComplete}
			label={label}
			value={email}
			handler={setEmail}
		/>
	);

	const passwordInput = (label: string) => (
		<Input
			type="password"
			name="password"
			autoComplete={mode === "register" ? "new-password" : "current-password"}
			label={label}
			value={password}
			handler={setPassword}
		/>
	);

	const newPasswordInput = (
		<Input
			type="password"
			name="new-password"
			autoComplete="new-password"
			label="New password"
			value={newPassword}
			handler={setNewPassword}
		/>
	);

	const submitButton = (label: string, handler: Submit) => (
		<Button
			primary={mode === "login" || mode === "register"}
			text={label}
			handler={() => handler({ name, email, password, newPassword })}
		/>
	);

	const formFields: Record<AuthFormMode, ReactNode> = {
		login: (
			<>
				{emailInput("Email")}
				{passwordInput("Password")}
				{submitButton("Login", login)}
			</>
		),
		register: (
			<>
				{nameInput("Name")}
				{emailInput("Email")}
				{passwordInput("Password")}
				{submitButton("Register", register)}
			</>
		),
		update: (
			<>
				<Heading small text="Feature currently unavailable" />
				{passwordInput("Old password")}
				{nameInput("New name")}
				{emailInput("New email")}
				{newPasswordInput}
				{submitButton("Done", update)}
			</>
		),
		connect: (
			<>
				{/* My PTs: (component consiting of blocks - 1 for each connected PT) */}
				<Heading small text="Feature currently unavailable" />
				<Text>
					By connecting with a PT, you authrize him/her to view and modify your protocol and
					exercise log.
				</Text>
				{emailInput("PT email", "off") /* somebody else's */}
				{passwordInput("Your password")}
				{submitButton("Connect", connect)}
			</>
		),
		remove: (
			<>
				<Heading small text="Caution!" />
				<Text>
					This deletes your account, your entries, your protocols and everything you published, on
					the server and on this device. It can't be undone.
				</Text>
				<Text>
					Two things stay. Your other devices keep their copy until you clear it there. Protocols
					that other people imported from you keep your name.
				</Text>
				{passwordInput("Password")}
				{submitButton("CLOSE ACCOUNT", remove)}
			</>
		),
	};

	return (
		<Stack compact>
			<Fieldset disabled={isPending}>{formFields[mode]}</Fieldset>
			<Button text="Back" handler={goBack} />
		</Stack>
	);
};

export default AuthForm;
