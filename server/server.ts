// Entry point: load .env, then connect to MongoDB and listen. The app itself is built in server/app.ts.
import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "node:path";

// Load .env before the app is built: server/app.ts reads NODE_ENV while building.
// The server runs with its working directory in server/, but .env stays at the repo root.
dotenv.config({ path: path.join(import.meta.dirname, "..", ".env") });

// Imported dynamically because static imports are hoisted above the dotenv call.
const { createApp } = await import("./app.ts");
const { createLogger } = await import("./logger.ts");

// One pino logger for startup and requests, so Cloud Logging parses every line.
const logger = createLogger();
const app = createApp({ logger });

mongoose
	.connect(process.env.MONGO_URI ?? "")
	.then(() => logger.info("MongoDB connected"))
	.catch((err: unknown) => logger.error({ err }, "MongoDB connection failed"));

const port = process.env.PORT || 5000;

app.listen(Number(port), (err?: Error) => {
	if (err) throw err;
	logger.info({ port: Number(port) }, `Server started on port ${port}`);
});
