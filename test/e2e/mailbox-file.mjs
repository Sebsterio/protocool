// Where the server of the end-to-end tests writes its emails (server.mjs), and the tests read them (pages/mailbox.js).
import { tmpdir } from "node:os";
import path from "node:path";

export const mailboxOf = (port) => path.join(tmpdir(), `protocool-e2e-${port}-emails.jsonl`);
