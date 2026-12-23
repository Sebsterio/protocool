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

/** The status, or null when the client went away before there was an answer: until then Express says 200. */
export const serializeResponse = (res: Pick<Response, "statusCode" | "headersSent">) => ({
	statusCode: res.headersSent ? res.statusCode : null,
});

/**
 * Errors whose message is logged: the ones our own code throws, and a connection that failed. Any other message can quote
 * what was sent: a MongoDB duplicate key, a Mongoose validation error, and the JavaScript engine's too ("Failed to parse
 * URL from …" is a TypeError). So don't put request data in the message of an `Error`.
 */
const SAFE_MESSAGES = new Set([
	"Error",
	"HttpError",
	"MongoNetworkError",
	"MongoServerSelectionError",
	"MongooseServerSelectionError",
]);

/** The type of an error that has no class name. Not in the list above, so its message is left out. */
const UNKNOWN_TYPE = "UnknownError";

/** How many causes are followed: a chain can be circular, and logging must not throw. */
const MAX_CAUSES = 5;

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
	try {
		return describeError(error, MAX_CAUSES);
	} catch {
		// An error with odd properties, e.g. a stack that isn't text. Logging must not throw.
		return { type: UNKNOWN_TYPE };
	}
}

function describeError(error: unknown, causesLeft: number): LoggedError {
	if (!(error instanceof Error)) return { type: typeof error };
	// It can be missing, and a class can have no name
	const constructor: { name?: string } | undefined = error.constructor;
	const type = constructor?.name || UNKNOWN_TYPE;
	const message = SAFE_MESSAGES.has(type) ? error.message : undefined;
	const code: unknown = "code" in error ? error.code : undefined;
	const codeName: unknown = "codeName" in error ? error.codeName : undefined;
	return {
		type,
		...(message !== undefined && { message }),
		...((typeof code === "string" || typeof code === "number") && { code }),
		...(typeof codeName === "string" && { codeName }),
		stack: [message === undefined ? type : `${type}: ${message}`, ...framesOf(error)].join("\n"),
		...(error.cause instanceof Error &&
			causesLeft > 0 && { cause: describeError(error.cause, causesLeft - 1) }),
	};
}

/** The stack's frames. The stack starts with the message, and a line of that can look like a frame, so it goes first. */
function framesOf({ stack = "", message }: Error): string[] {
	const start = stack.indexOf(message);
	const frames = start === -1 ? stack : stack.slice(start + message.length);
	return frames.split("\n").filter((line) => /^\s+at /.test(line));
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
			hooks: {
				// Without a text of its own, pino copies the error's message into the line
				logMethod(args, method) {
					const [first, ...rest]: unknown[] = args;
					const isError =
						first instanceof Error ||
						(typeof first === "object" && first !== null && "err" in first);
					if (isError && rest[0] === undefined) return method.call(this, first, "Unexpected error");
					return method.apply(this, args);
				},
			},
		},
		stream
	);
}
