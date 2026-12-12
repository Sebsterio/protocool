// Seeds a whole protocol through the real write path (validation, stamp, outbox). Tests only: it replaces whatever the
// record holds, a tombstone included. The app patches a saved protocol instead (`@/data/protocol-edits.ts`).
import { db } from "@/data/db.ts";
import type { AppDatabase } from "@/data/db.ts";
import { putProtocol, write } from "@/data/write.ts";
import type { ProtocolData } from "@workout-optimizer/shared";

export const saveProtocol = (id: string, data: ProtocolData, database: AppDatabase = db) =>
	write(database, () => putProtocol(database, id, data));
