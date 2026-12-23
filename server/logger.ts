// The pino logger: JSON lines on stdout. The serializers name what is logged of a request, an answer and an error, so
// headers and bodies never reach the log. The redaction is a second net, for anything logged another way.
import type { Request, Response } from "express";
import pino, { type DestinationStream } from "pino";

const REDACT_PATHS = [
	"req.headers.authorization",
	"req.headers.cookie",
	'req.headers["x-auth-token"]',
	// A Referer can carry a token in its query string (e.g. a password-reset page, M6).
	"req.headers.referer",
	'res.headers["set-cookie"]',
	"password",
	"*.password",
	"req.body.password",
];

/**
 * What a request leaves in the log (#223): its id, method and path. No headers, no client IP, and no query string, which
 * can carry a token or a password (e.g. a reset link).
 */
export const serializeRequest = (req: Pick<Request, "id" | "method" | "originalUrl">) => ({
	id: req.id,
	method: req.method,
	url: req.originalUrl.split("?")[0],
});

export const serializeResponse = ({ statusCode }: Pick<Response, "statusCode">) => ({ statusCode });

/**
 * Errors whose message is written by code, not made from data: ours, the JavaScript engine's, and a connection that
 * failed. Others can quote what was sent (a MongoDB duplicate key, a Mongoose validation error, a JSON syntax error).
 */
const SAFE_MESSAGES = new Set([
	"Error",
	"HttpError",
	"TypeError",
	"RangeError",
	"ReferenceError",
	"MongoNetworkError",
	"MongoServerSelectionError",
	"MongooseServerSelectionError",
]);

interface LoggedError {
	type: string;
	message?: string;
	code?: string | number;
	codeName?: string;
	stack?: string;
	cause?: LoggedError;
}

/**
 * What an error leaves in the log (#223): its type, its codes, where it was thrown and its cause. The message only for
 * the types above, and never its other properties, which can hold the document that was being written.
 */
export function serializeError(error: unknown): LoggedError {
	if (!(error instanceof Error)) return { type: typeof error };
	const type = error.constructor.name;
	const message = SAFE_MESSAGES.has(type) ? error.message : undefined;
	const code: unknown = "code" in error ? error.code : undefined;
	const codeName: unknown = "codeName" in error ? error.codeName : undefined;
	// The frames only: the first lines of the stack repeat the message
	const frames = (error.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line));
	return {
		type,
		...(message !== undefined && { message }),
		...((typeof code === "string" || typeof code === "number") && { code }),
		...(typeof codeName === "string" && { codeName }),
		stack: [message === undefined ? type : `${type}: ${message}`, ...frames].join("\n"),
		...(error.cause instanceof Error && { cause: serializeError(error.cause) }),
	};
}

/** Creates a logger. `stream` is for tests that capture the output; the default is stdout. */
export function createLogger({
	level = process.env.LOG_LEVEL || "info",
	stream,
}: { level?: string; stream?: DestinationStream } = {}) {
	return pino(
		{
			level,
			redact: { paths: REDACT_PATHS, censor: "[Redacted]" },
			serializers: { err: serializeError },
		},
		stream
	);
}
