// The client build on a server of its own, which a test can stop and give a new version. It has no API: it answers that
// nobody is signed in.
import { cp, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIST = fileURLToPath(new URL("../../client/dist/", import.meta.url));
const TYPES = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
	".png": "image/png",
	".svg": "image/svg+xml",
	".webmanifest": "application/manifest+json",
};

export class DeployedApp {
	static async start() {
		const app = new DeployedApp();
		app.folder = await mkdtemp(path.join(tmpdir(), "protocool-pwa-"));
		await cp(DIST, app.folder, { recursive: true });
		app.server = createServer((req, res) => app.answer(req, res));
		await new Promise((resolve) => app.server.listen(0, "localhost", resolve));
		app.url = `http://localhost:${app.server.address().port}`;
		return app;
	}

	async answer(req, res) {
		const { pathname } = new URL(req.url, this.url);
		const send = (status, type, body) =>
			res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-cache" }).end(body);
		if (pathname.startsWith("/api/"))
			return pathname === "/api/auth/get-session"
				? send(200, "application/json", "null")
				: send(404, "application/json", "{}");
		// As the real server does (ADR 0031): a page address gives the page, a missing file in /assets doesn't
		const isFile = path.extname(pathname) !== "";
		const name = isFile ? pathname : "/index.html";
		try {
			send(200, TYPES[path.extname(name)], await readFile(path.join(this.folder, name)));
		} catch {
			send(404, "text/plain", "Not found");
		}
	}

	/** Replaces the build with another version: every script has a new name, and the page says which version it is. */
	async deploy(version) {
		const assets = path.join(this.folder, "assets");
		const scripts = (await readdir(assets)).filter((name) => name.endsWith(".js"));
		const files = ["index.html", "sw.js", ...scripts.map((name) => path.join("assets", name))];
		for (const file of files) {
			let text = await readFile(path.join(this.folder, file), "utf8");
			for (const name of scripts) text = text.replaceAll(name, `${version}-${name}`);
			if (file === "index.html") text = text.replace("<html", `<html data-version="${version}"`);
			// The files without a hash in their name have a revision
			if (file === "sw.js") text = text.replace(/revision:"\w+"/g, `revision:"${version}"`);
			await writeFile(path.join(this.folder, file), text);
		}
		for (const name of scripts)
			await rename(path.join(assets, name), path.join(assets, `${version}-${name}`));
	}

	/** From here on every request fails, as without a network. */
	async goOffline() {
		if (!this.server.listening) return;
		this.server.closeAllConnections();
		await new Promise((resolve) => this.server.close(resolve));
	}

	async stop() {
		await this.goOffline();
		await rm(this.folder, { recursive: true, force: true });
	}
}
