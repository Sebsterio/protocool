// One error handler for the whole API. Every failure answers { error: { code, message } } with a message that is ours;
// stack traces, Mongoose and MongoDB messages stay in the log (with the request id) and never reach the client.
// Validation failures (400) add `fields`: the failing paths, never the values.
import type { ErrorCode } from "@app/shared";
import type { NextFunction, Request, Response } from "express";

/** An error a route raises on purpose: the status, a snake_case code and a message that is safe to show. */
export class HttpError extends Error {
	status: number;
	code: ErrorCode;
	fields?: string[];
	/** For a 5xx that is part of the normal course: logged at info level, so that it raises no alert. */
	isExpected = false;

	constructor(status: number, code: ErrorCode, message: string, fields?: string[]) {
		super(message);
		this.name = "HttpError";
		this.status = status;
		this.code = code;
		if (fields) this.fields = fields;
	}
}

interface Described {
	status: number;
	code: ErrorCode;
	message: string;
	fields?: string[];
}

/** What the errors Mongoose, MongoDB, body-parser and Express raise have in common, as far as describe() reads. */
interface LooseError {
	name?: string;
	path?: string;
	errors?: Record<string, unknown>;
	code?: unknown;
	type?: unknown;
	status?: unknown;
	statusCode?: unknown;
}

const INTERNAL: Described = { status: 500, code: "internal", message: "Something went wrong" };

function describe(err: unknown): Described {
	if (err instanceof HttpError) {
		const { status, code, message, fields } = err;
		return fields ? { status, code, message, fields } : { status, code, message };
	}
	const e: LooseError = typeof err === "object" && err !== null ? err : {};
	// Mongoose: input that does not fit the schema or cannot be cast to its type.
	// The message names the failing fields (schema paths, ours), never the values or Mongoose's own text (ADR 0023).
	if (e.name === "ValidationError" || e.name === "CastError") {
		const paths = e.name === "ValidationError" ? Object.keys(e.errors ?? {}) : [e.path];
		const fields = paths.filter(Boolean).sort().join(", ");
		return {
			status: 400,
			code: "bad_request",
			message: fields ? `Invalid fields: ${fields}` : "Invalid request data",
		};
	}
	// express.json (body-parser): the errors it raises carry a `type`.
	if (e.type === "entity.too.large") {
		return { status: 413, code: "payload_too_large", message: "Request body too large" };
	}
	const status = e.status ?? e.statusCode;
	if (status === 415)
		return { status, code: "unsupported_media_type", message: "Unsupported media type" };
	if (typeof e.type === "string" && status === 400) {
		return { status: 400, code: "bad_request", message: "Invalid request body" };
	}
	// Other client errors raised by Express or its middleware (e.g. a malformed %-escape in a path) keep their 4xx.
	if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status < 500) {
		return status === 404
			? { status, code: "not_found", message: "Not found" }
			: { status, code: "bad_request", message: "Bad request" };
	}
	return INTERNAL;
}

/** For unknown paths under /api and missing files under /assets: registered after what does answer there. */
export function notFound(_req: Request, _res: Response, next: NextFunction): void {
	next(new HttpError(404, "not_found", "Not found"));
}

/**
 * Answers 503 when a request has no answer after `ms`: the database may never give one. Not through next(): what the
 * request's own handler does later goes there, and after a second error Express ends the connection.
 */
export function limitTime(ms: number) {
	return (req: Request, res: Response, next: NextFunction): void => {
		const timer = setTimeout(() => {
			if (res.headersSent) return;
			// A slow upload is no fault of the server's, and it mustn't raise an alert
			const error = req.complete
				? new HttpError(
						503,
						"unavailable",
						"The server took too long to answer. It may still have gone through, so check before you try again."
					)
				: new HttpError(408, "bad_request", "The connection is too slow. Please try again later.");
			if (!req.complete) res.set("Connection", "close");
			errorHandler(error, req, res, next);
		}, ms);
		res.once("close", () => clearTimeout(timer));
		next();
	};
}

// Express recognises an error handler by its four parameters.
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
	const { status, code, message, fields } = describe(err);
	// pino-http logs the response once it ends: a 5xx at error level with this error (and the request id), so the
	// handler doesn't log it again.
	if (status >= 500) Object.assign(res, { err });
	// The request had its 503 already (limitTime), and its connection may be serving the next one by now
	if (res.writableEnded) return void req.log.warn({ err }, "Failed after its answer");
	if (res.headersSent) return void req.socket.destroy();
	// The failed answer can already have its own caching header: a file in /assets that couldn't be read would leave its
	// error in the browser for a year (ADR 0031).
	res.set("Cache-Control", "no-store");
	res.status(status).json({ error: fields ? { code, message, fields } : { code, message } });
}
