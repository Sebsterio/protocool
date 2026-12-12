// Database seeding helpers shared by the component tests (the database itself is fresh for every test, setup.js).
import { db } from "@/data/db.ts";
import { setMeta, setMode } from "@/data/meta.ts";
import { ensureStarter, setCurrentProtocol } from "@/data/protocols.ts";

import { saveProtocol } from "../unit/support/save-protocol.ts";

// The app's first start: the starter protocol is saved (App does this at startup)
export const withStandardProtocol = () => ensureStarter();

// The user chose "Continue as guest"
export const startGuest = async () => {
	await ensureStarter();
	await setMode("guest");
};

// The user is signed in (pair with `renderApp(url, { user })`)
export const startAccount = async () => {
	await ensureStarter();
	await setMode("account");
	await setMeta("accountId", "u1"); // the device holds the account of `user`
};

export const user = { id: "u1", name: "Ann" };

// A protocol of the user's own, with the targets given
export const withProtocol = async (id, data, { current = false } = {}) => {
	await saveProtocol(id, { description: "", sources: [], ...data });
	if (current) await setCurrentProtocol(id);
};

export const target = (id, name, extra = {}) => ({
	id,
	name,
	icon: "arms",
	levels: [
		{ id: "l-light", label: "Light", intensity: 1, recovery: 0 },
		{ id: "l-hard", label: "Hard", intensity: 3, recovery: 2 },
	],
	metrics: [
		{ id: "p-sets", label: "sets", type: "number", default: 3 },
		{ id: "p-warm", label: "warm", type: "checkbox", default: false },
	],
	...extra,
});

export const savedProtocol = (id) => db.protocols.get(id);
