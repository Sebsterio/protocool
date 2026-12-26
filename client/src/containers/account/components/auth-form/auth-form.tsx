import { useState } from "react";
import type { ReactNode, SubmitEvent } from "react";

import { Button, Fieldset, Heading, Input, Stack, Text } from "@/components";

export type AuthFormMode = "login" | "register" | "password" | "remove" | "forgot";

export interface AuthFormData {
	name: string;
	email: string;
	password: string;
	newPassword: string;
}

export const TAKES_SECONDS = "This takes a few seconds.";

type Submit = (data: AuthFormData) => void;

export interface AuthFormProps {
	mode: AuthFormMode;
	goBack: () => void;
	/** Opens the form for a forgotten password, from the log in form. */
	forget?: () => void;
	/** An action is under way: it can't be sent again. */
	isPending: boolean;
	login: Submit;
	register: Submit;
	password: Submit;
	remove: Submit;
	forgot: Submit;
}

const AuthForm = ({
	mode,
	goBack,
	isPending,
	login,
	register,
	password: changePassword,
	remove,
	forget,
	forgot,
}: AuthFormProps) => {
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");

	const data = { name, email, password, newPassword };
	const submit = { login, register, password: changePassword, remove: undefined, forgot }[mode];
	const handleSubmit = (e: SubmitEvent<HTMLFormElement>) => {
		e.preventDefault();
		submit?.(data);
	};

	// ---------------------- Render ----------------------

	const emailInput = (
		<Input
			type="email"
			name="email"
			autoComplete="email"
			label="Email"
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
		<Button primary={mode === "login" || mode === "register" || mode === "forgot"} text={label} />
	);

	const formFields: Record<AuthFormMode, ReactNode> = {
		login: (
			<>
				{emailInput}
				{passwordInput("Password")}
				{submitButton("Login")}
			</>
		),
		register: (
			<>
				<Input
					type="text"
					name="name"
					autoComplete="name"
					label="Name"
					value={name}
					handler={setName}
				/>
				{emailInput}
				{passwordInput("Password")}
				{submitButton("Register")}
			</>
		),
		password: (
			<>
				<Text>This logs you out on all other devices.</Text>
				{passwordInput("Old password")}
				{newPasswordInput}
				{submitButton("Change password")}
			</>
		),
		forgot: (
			<>
				<Text>
					We send you a link to set a new password, if your account's email address is confirmed.
				</Text>
				{emailInput}
				{submitButton("Send link")}
				{isPending && <Text>{TAKES_SECONDS}</Text>}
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
			{mode === "login" && forget && (
				<Button text="Forgot your password?" disabled={isPending} handler={forget} />
			)}
			<Button text="Back" handler={goBack} />
		</Stack>
	);
};

export default AuthForm;
