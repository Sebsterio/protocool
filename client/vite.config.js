import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// The app's background in the light Sky theme (tokens.css), as in index.html's theme-color
const BACKGROUND = "#f5f9fe";

// The service worker and the manifest (ADR 0026). The browser's side of it is src/utils/service-worker.ts. There is no
// service worker in dev.
const pwa = VitePWA({
	strategies: "generateSW",
	// A new version waits until the user accepts it (A-17)
	registerType: "prompt",
	injectRegister: false,
	manifest: {
		id: "/",
		name: "Protocool",
		short_name: "Protocool",
		description: "A local-first workout tracker",
		start_url: "/",
		scope: "/",
		display: "standalone",
		theme_color: BACKGROUND,
		background_color: BACKGROUND,
		icons: [
			{ src: "/icon-192.png", sizes: "192x192", type: "image/png" },
			{ src: "/icon-512.png", sizes: "512x512", type: "image/png" },
			{
				src: "/icon-maskable-512.png",
				sizes: "512x512",
				type: "image/png",
				purpose: "maskable",
			},
		],
	},
	workbox: {
		globPatterns: ["**/*.{html,js,css,png,svg}"],
		// Every page address opens the app; the API isn't the app's
		navigateFallback: "/index.html",
		navigateFallbackDenylist: [/^\/api\//],
		// The tab that installs it has it at once, and not after a reload only
		clientsClaim: true,
		cleanupOutdatedCaches: true,
		inlineWorkboxRuntime: true,
		sourcemap: false,
	},
});

// The libraries that every page needs, in files of their own (ADR 0031): they change less often than the app, so a browser
// that has the last version downloads only the app's own code again. A library that isn't named here goes where the
// bundler puts it, and one that only a lazy page uses stays with that page. `shared` is the app's own code that more than one
// page uses: once there are groups, the bundler would make a file of its own for each combination of pages. `$initial`
// keeps to what the start needs, so that code of lazy pages alone isn't loaded with it.
const GROUPS = [
	{ name: "react", test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler|react-router)[\\/]/ },
	{
		name: "auth",
		test: /[\\/]node_modules[\\/](?:better-auth|@better-auth|@better-fetch|nanostores)[\\/]/,
	},
	{ name: "dexie", test: /[\\/]node_modules[\\/](?:dexie|dexie-react-hooks)[\\/]/ },
	{ name: "query", test: /[\\/]node_modules[\\/]@tanstack[\\/]/, tags: ["$initial"] },
	{ name: "zod", test: /[\\/]node_modules[\\/]zod[\\/]/ },
	{
		name: "shared",
		test: /[\\/](?:client|shared)[\\/]src[\\/]/,
		minShareCount: 2,
		tags: ["$initial"],
	},
];

export default defineConfig({
	plugins: [react(), pwa],
	resolve: {
		alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
	},
	build: {
		rolldownOptions: { output: { codeSplitting: { groups: GROUPS } } },
	},
	server: {
		port: 3000,
		strictPort: true,
		proxy: { "/api": "http://localhost:5000" },
	},
});
