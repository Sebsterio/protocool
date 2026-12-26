import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { mailboxOf } from "../mailbox-file.mjs";

/** The emails that the server has sent to one address. */
export class Mailbox {
	constructor(address) {
		this.address = address;
	}

	async emails() {
		const text = await readFile(mailboxOf(process.env.E2E_PORT || "5055"), "utf8");
		const all = text.split("\n").filter(Boolean).map(JSON.parse);
		return all.filter(({ to }) => to === this.address);
	}

	/** The link in the newest email with this subject, once it is there. */
	async link(subject) {
		let found;
		await expect
			.poll(async () => {
				const email = (await this.emails()).findLast((email) => email.subject.startsWith(subject));
				found = /https?:\S+/.exec(email?.text ?? "")?.[0];
				return found;
			})
			.toBeDefined();
		return found;
	}
}
