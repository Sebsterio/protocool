// Chrome's tabs on the Android emulator, over its own debugging protocol. Playwright tells every page that it's visible
// and has the focus, so its pages never go to the background.
const PORT = 9333;

export class ChromeTabs {
	static async start(device) {
		const shell = async (command) => String(await device.shell(command));
		await shell("pm clear com.android.chrome");
		await shell("am set-debug-app --persistent com.android.chrome"); // for the flags to count
		await shell('echo "chrome --disable-fre --no-first-run" > /data/local/tmp/chrome-command-line');
		const tabs = new ChromeTabs();
		tabs.shell = shell;
		return tabs;
	}

	/** Opens the address in a new tab, which comes to the front. */
	async open(url) {
		await this.shell(
			`am start -W -n com.android.chrome/com.google.android.apps.chrome.Main -a android.intent.action.VIEW --ez create_new_tab true -d ${url}`
		);
		const find = async () => {
			const answer = await fetch(`http://localhost:${PORT}/json/list`).catch(() => null);
			const all = answer?.ok ? await answer.json() : [];
			return all.find((tab) => tab.type === "page" && tab.url === url);
		};
		for (let i = 0; i < 60; i++) {
			const target = await find();
			if (target) return Tab.connect(target.webSocketDebuggerUrl);
			await new Promise((resolve) => setTimeout(resolve, 500));
		}
		throw new Error(`No tab with ${url}`);
	}
}

class Tab {
	static async connect(url) {
		const tab = new Tab();
		tab.socket = new WebSocket(url);
		tab.waiting = new Map();
		tab.socket.onmessage = ({ data }) => {
			const { id, result, error } = JSON.parse(data);
			const waiting = tab.waiting.get(id);
			tab.waiting.delete(id);
			if (error) waiting?.reject(new Error(error.message));
			else waiting?.resolve(result);
		};
		await new Promise((resolve, reject) => {
			tab.socket.onopen = resolve;
			tab.socket.onerror = () => reject(new Error(`No connection to ${url}`));
		});
		return tab;
	}

	send(method, params = {}) {
		const id = (this.lastId = (this.lastId ?? 0) + 1);
		this.socket.send(JSON.stringify({ id, method, params }));
		return new Promise((resolve, reject) => this.waiting.set(id, { resolve, reject }));
	}

	/** Runs the function in the page, and gives what it returns. */
	async run(code) {
		const { result, exceptionDetails } = await this.send("Runtime.evaluate", {
			expression: `(${code})()`,
			awaitPromise: true,
			returnByValue: true,
			userGesture: true,
		});
		if (exceptionDetails)
			throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
		return result.value;
	}

	/** What a phone does to a tab in the background, sooner or later. */
	suspend() {
		return this.send("Page.setWebLifecycleState", { state: "frozen" });
	}

	close() {
		this.socket.close();
	}
}
