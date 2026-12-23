// Entry point: load .env, then connect to MongoDB and listen. The app itself is built in server/app.ts.
import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "node:path";

// Load .env before the app is built: server/app.ts reads NODE_ENV while building.
// The server runs with its working directory in server/, but .env stays at the repo root.
dotenv.config({ path: path.join(import.meta.dirname, "..", ".env") });

// Imported dynamically because static imports are hoisted above the dotenv call.
const { createApp } = await import("./app.ts");
const { parseMongoUri } = await import("./config.ts");
const { createLogger } = await import("./logger.ts");

// One pino logger for startup and requests, so Cloud Logging parses every line.
const logger = createLogger();
const app = createApp({ logger });

mongoose
	.connect(parseMongoUri(process.env.MONGO_URI))
	.then(() => logger.info("MongoDB connected"))
	.catch((err: unknown) => {
		// Mongoose retries a connection it has lost, but not the first one. So the process ends, and the platform (or the
		// developer) starts it again, instead of a server that answers 503 for good (#134).
		logger.fatal({ err }, "MongoDB connection failed");
		process.exit(1);
	});

const port = process.env.PORT || 5000;

const server = app.listen(Number(port), (err?: Error) => {
	if (err) throw err;
	logger.info({ port: Number(port) }, `Server started on port ${port}`);
});

// The platform stops a container with SIGTERM and kills it 10 seconds later (Cloud Run). Requests under way get their
// answers first. As a container's main process, Node would otherwise ignore the signal.
process.once("SIGTERM", () => {
	logger.info("Stopping");
	// A connection that is kept alive after its last answer would hold the server up for seconds
	setInterval(() => server.closeIdleConnections(), 250).unref();
	// A request that never ends, or a database that can't be reached, would hold it up for longer than it has
	setTimeout(() => process.exit(1), 8_000).unref();
	server.close(() => {
		mongoose
			.disconnect()
			.catch((err: unknown) => logger.error({ err }, "MongoDB didn't disconnect"))
			.finally(() => process.exit(0));
	});
});
