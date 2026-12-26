// The two emails that the app sends (#468, ADR 0024): the link that confirms an address, and the link that sets a new
// password. They go through Resend's API. Without a key (previews, tests, most development) there is no sender, and the
// endpoints that need one answer 503.
//
// A link lets its holder act, so neither it nor the address is ever logged. The token is in the fragment of the link, which
// browsers don't send: so it reaches no log, neither ours nor the hosting's.
import mongoose from "mongoose";

import { EMAILS_PER_DAY, EMAIL_TIMEOUT_MS } from "./limits.ts";
import { HttpError } from "./middleware/errors.ts";
import EmailCount from "./models/email-count.ts";

const RESEND_URL = "https://api.resend.com/emails";
const DUPLICATE_KEY = 11000;

export interface Email {
	to: string;
	subject: string;
	text: string;
	html: string;
}
/** The provider refused the email, so it wasn't sent and doesn't count. After a timeout nobody knows, and it counts. */
export class EmailRefused extends Error {}

/** Rejects when the provider hasn't taken the email: with EmailRefused when it said so. */
export type SendEmail = (email: Email) => Promise<void>;

export type EmailKind = keyof typeof EMAILS_PER_DAY;

/** The provider's key, and what the emails are sent from, such as `Protocool <hello@example.com>`. */
export interface EmailSettings {
	apiKey: string;
	from: string;
}

export const createResendSender =
	({ apiKey, from }: EmailSettings): SendEmail =>
	async (email) => {
		const answer = await fetch(RESEND_URL, {
			method: "POST",
			headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
			body: JSON.stringify({ from, ...email }),
			signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
		});
		// The body can quote the address, so only the status is kept
		await answer.body?.cancel();
		if (!answer.ok) throw new EmailRefused(`The email provider answered ${answer.status}`);
	};

/** What the user gets when an email can't be sent. It raises no alert by itself: the cause is logged where it is known. */
export function emailUnavailable(message: string): HttpError {
	const error = new HttpError(503, "unavailable", message);
	error.isExpected = true;
	return error;
}

const dayOf = (date: Date, kind: EmailKind) => `${date.toISOString().slice(0, 10)}:${kind}`; // the provider's day is UTC too

/** Takes back an email that wasn't sent. Otherwise addresses that the provider refuses could use up a day. */
export const uncountEmail = (kind: EmailKind) =>
	EmailCount.updateOne(
		{ _id: dayOf(new Date(), kind), count: { $gt: 0 } },
		{ $inc: { count: -1 } }
	);

/**
 * Counts an email against the day's number for its kind. False when the day has no more. The provider has a limit for all
 * of them together, so without this many new accounts would use up the emails that a forgotten password needs.
 */
export async function countEmail(kind: EmailKind): Promise<boolean> {
	const now = new Date();
	const _id = dayOf(now, kind);
	const count = () =>
		EmailCount.updateOne(
			{ _id, count: { $lt: EMAILS_PER_DAY[kind] } },
			{ $inc: { count: 1 }, $setOnInsert: { at: now } },
			{ upsert: true }
		);
	for (let isRetry = false; ; isRetry = true)
		try {
			await count();
			return true;
		} catch (error) {
			// The day's record doesn't match, because it is full, or because another first email has just made it
			const isTaken =
				error instanceof mongoose.mongo.MongoServerError && error.code === DUPLICATE_KEY;
			if (!isTaken) throw error;
			if (isRetry) return false;
		}
}

const compose = (
	to: string,
	subject: string,
	{ intro, action, link, outro }: Record<"intro" | "action" | "link" | "outro", string>
): Email => ({
	to,
	subject,
	text: `${intro}\n\n${link}\n\n${outro}\n`,
	// Nothing in here comes from a user: an account's name could carry a stranger's message to any address
	html: `<p>${intro}</p><p><a href="${link}">${action}</a></p><p>${outro}</p>`,
});

export const confirmationEmail = (to: string, appOrigin: string, token: string): Email =>
	compose(to, "Confirm your email address for Protocool", {
		intro:
			"Please confirm that this is your email address. You can then get back into your account if you forget your password.",
		action: "Confirm my email address",
		link: `${appOrigin}/confirm-email#token=${token}`,
		outro:
			"The link works for 24 hours. If you haven't created an account at Protocool, please ignore this email.",
	});

export const resetEmail = (to: string, appOrigin: string, token: string): Email =>
	compose(to, "Set a new password for Protocool", {
		intro: "Someone, hopefully you, has asked for a new password for your Protocool account.",
		action: "Set a new password",
		link: `${appOrigin}/reset-password#token=${token}`,
		outro:
			"The link works once, for 1 hour. If it wasn't you, please ignore this email. Your password stays as it is.",
	});
