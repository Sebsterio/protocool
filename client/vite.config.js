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

export default defineConfig({
	plugins: [react(), pwa],
	resolve: {
		alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
	},
	server: {
		port: 3000,
		strictPort: true,
		proxy: { "/api": "http://localhost:5000" },
	},
});
