// Which entries are being edited, in this tab or another one: sync doesn't send them (M-29). A Web Lock per entry tells the
// other tabs, and the browser ends it with its tab. Without that API (an old browser, or a page without HTTPS) only this
// tab knows.
const PREFIX = "protocool:editing:";

/** The entries that this tab holds, and how many times. The lock itself is granted a moment later. */
const own = new Map<string, number>();

// Typed as always there, which it isn't
const locks = (): LockManager | undefined =>
	typeof navigator === "undefined" ? undefined : navigator.locks;

/** Marks the entry as being edited. Returns what ends that; it resolves once the other tabs see it too. */
export function lockEntry(id: string): () => Promise<void> {
	own.set(id, (own.get(id) ?? 0) + 1);
	let end = () => {};
	const ended = new Promise<void>((resolve) => (end = resolve));
	const lock = locks()
		?.request(PREFIX + id, { mode: "shared" }, () => ended)
		.catch(() => undefined); // refused: as without the API
	return async () => {
		const left = (own.get(id) ?? 1) - 1;
		if (left) own.set(id, left);
		else own.delete(id);
		end();
		await lock;
	};
}

/** The ids of the entries that are being edited in any tab. */
export async function heldEntries(): Promise<Set<string>> {
	const query = await locks()
		?.query()
		.catch(() => undefined);
	const names = (query?.held ?? []).flatMap(({ name }) => name ?? []);
	const elsewhere = names
		.filter((name) => name.startsWith(PREFIX))
		.map((name) => name.slice(PREFIX.length));
	return new Set([...own.keys(), ...elsewhere]);
}
