import { useState } from "react";
import type { ReactNode, SubmitEvent } from "react";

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

	const data = { name, email, password, newPassword };
	const submit = { login, register, update, connect, remove: undefined }[mode];
	const handleSubmit = (e: SubmitEvent<HTMLFormElement>) => {
		e.preventDefault();
		submit?.(data);
	};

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

	const submitButton = (label: string) => (
		<Button primary={mode === "login" || mode === "register"} text={label} />
	);

	const formFields: Record<AuthFormMode, ReactNode> = {
		login: (
			<>
				{emailInput("Email")}
				{passwordInput("Password")}
				{submitButton("Login")}
			</>
		),
		register: (
			<>
				{nameInput("Name")}
				{emailInput("Email")}
				{passwordInput("Password")}
				{submitButton("Register")}
			</>
		),
		update: (
			<>
				<Heading small text="Feature currently unavailable" />
				{passwordInput("Old password")}
				{nameInput("New name")}
				{emailInput("New email")}
				{newPasswordInput}
				{submitButton("Done")}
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
				{submitButton("Connect")}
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
				{/* Enter doesn't close the account: it can't be undone */}
				<Button type="button" text="CLOSE ACCOUNT" handler={() => remove(data)} />
			</>
		),
	};

	return (
		<Stack compact>
			{/* The server checks the fields, and the alert says what is wrong */}
			<form noValidate onSubmit={handleSubmit}>
				<Stack compact>
					<Fieldset disabled={isPending}>{formFields[mode]}</Fieldset>
				</Stack>
			</form>
			<Button text="Back" handler={goBack} />
		</Stack>
	);
};

export default AuthForm;
