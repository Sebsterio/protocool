// Builds the Express app. Importing this file has no side effects beyond Mongoose's strictQuery setting: it doesn't
// load .env, connect to MongoDB or listen. server/server.ts does those, and tests build their own app.
//
// Order matters: the client-IP header, logging and security headers first, then Better Auth (which reads its own
// request bodies, so it comes before express.json()), body parsing, the API routes, the JSON 404 for unknown /api
// paths, the SPA fallback (production), and the one error handler last.
import { SYNC_LIMITS, endpoints, sync as syncEndpoint } from "@app/shared";
import { toNodeHandler } from "better-auth/node";
import compression from "compression";
import express, { type Express, type Request } from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";

import {
	AUTH_METHODS,
	AUTH_PATHS,
	CLIENT_IP_HEADER,
	EMAIL_PATHS,
	createAuthProvider,
} from "./auth.ts";
import { parseAppUrl, parseAuthSecret, parseEmailSettings, parseTrustProxyHops } from "./config.ts";
import { type SendEmail, createResendSender, emailUnavailable } from "./email.ts";
import { createIndexCheck } from "./indexes.ts";
import {
	ANSWER_TIMEOUT_MS,
	MAX_ANONYMOUS_REQUESTS_PER_MINUTE,
	MAX_REQUESTS_PER_MINUTE,
	RESET_ANSWER_MS,
} from "./limits.ts";
import {
	createLogger,
	serializeError,
	serializeRequest,
	serializeResponse,
	traceFields,
} from "./logger.ts";
import { HttpError, errorHandler, limitTime, notFound } from "./middleware/errors.ts";
import { createRateLimiter } from "./rate-limit.ts";
import { createRoute, hasOtherBody } from "./route.ts";
import * as health from "./routes/health.ts";
import * as library from "./routes/library.ts";
import * as syncRoute from "./routes/sync.ts";
import { requireOn } from "./switches.ts";

const CLIENT_DIST = path.join(import.meta.dirname, "..", "client", "dist");

// Request bodies are JSON. POST /api/sync has its own, larger limit (SYNC_LIMITS.serverBodyLimitBytes; ADR 0020 addendum).
export const JSON_BODY_LIMIT = "100kb";

// The CSP for the SPA: everything from this origin. fontSrc is spelled out because Helmet's default allows any https
// font. Vite inlines small assets as data: URIs. upgrade-insecure-requests is off: it would break plain-http localhost
// runs, and the production deployment terminates TLS at the proxy.
// A browser that has opened the app before gets index.html from its service worker, with the headers it was stored with,
// until the file itself changes and the user takes the new version (ADR 0026, A-17). So a change here alone reaches it
// only with the next change to the client.
export const CSP_DIRECTIVES = {
	defaultSrc: ["'self'"],
	scriptSrc: ["'self'"],
	styleSrc: ["'self'"],
	fontSrc: ["'self'"],
	imgSrc: ["'self'", "data:"],
	connectSrc: ["'self'"],
	frameAncestors: ["'none'"],
	objectSrc: ["'none'"],
	upgradeInsecureRequests: null,
};

// Keep Mongoose 5's loose query filtering: filter fields not in the schema are kept, not stripped. The step 9 models
// use strict: "throw" (ADR 0021).
mongoose.set("strictQuery", false);

/** The options of createApp, all optional: they are for tests and for overriding the environment. */
export interface AppOptions {
	logger?: Logger;
	trustProxyHops?: number;
	/** The app's own origin; default `new URL(APP_URL).origin`. */
	appOrigin?: string;
	/** Default BETTER_AUTH_SECRET. */
	authSecret?: string;
	/** Per account; default MAX_REQUESTS_PER_MINUTE. */
	maxRequestsPerMinute?: number;
	/** Per address, on the public endpoints; default MAX_ANONYMOUS_REQUESTS_PER_MINUTE. */
	maxAnonymousRequestsPerMinute?: number;
	/** Default ANSWER_TIMEOUT_MS. */
	answerTimeoutMs?: number;
	/** Sends the emails; default Resend with RESEND_API_KEY and EMAIL_FROM, and none without them. */
	sendEmail?: SendEmail;
	/** Default RESET_ANSWER_MS. */
	resetAnswerMs?: number;
	/** The folder of the client build to serve; default client/dist in production, and none otherwise. */
	clientDist?: string;
	routes?: (app: Express) => void;
}

function defaultSender(): SendEmail | undefined {
	const settings = parseEmailSettings(process.env.RESEND_API_KEY, process.env.EMAIL_FROM);
	return settings && createResendSender(settings);
}

/**
 * Whether Better Auth will see the URL that Express saw (#307). Its handler builds one from these headers, which the
 * client can write, and routes on that. A `Host` such as `x/api/auth/verify-password?` would reach an endpoint that is not
 * in AUTH_PATHS, and one that makes no URL would end in a 500.
 */
function hasUsableUrl(req: Request): boolean {
	const protocol = req.get("x-forwarded-proto") || "http";
	try {
		// A Request refuses more than a URL does, such as a login in the address
		const { url } = new globalThis.Request(`${protocol}://${req.headers.host}${req.originalUrl}`);
		return new URL(url).pathname === req.path && /^https?:/.test(url);
	} catch {
		return false;
	}
}

/**
 * Builds the app. The options are for tests: `logger` to capture log output, `trustProxyHops` to override
 * TRUST_PROXY_HOPS, `appOrigin` to override APP_URL, `maxRequestsPerMinute` for the rate limit, `answerTimeoutMs` for the time limit, `clientDist` to serve a
 * stand-in for the client build, and `routes(app)` to mount extra routes ahead of the 404 and error handlers.
 */
export function createApp({
	logger = createLogger(),
	trustProxyHops = parseTrustProxyHops(process.env.TRUST_PROXY_HOPS),
	appOrigin = parseAppUrl(process.env.APP_URL),
	authSecret = parseAuthSecret(process.env.BETTER_AUTH_SECRET),
	maxRequestsPerMinute = MAX_REQUESTS_PER_MINUTE,
	maxAnonymousRequestsPerMinute = MAX_ANONYMOUS_REQUESTS_PER_MINUTE,
	answerTimeoutMs = ANSWER_TIMEOUT_MS,
	sendEmail = defaultSender(),
	resetAnswerMs = RESET_ANSWER_MS,
	clientDist = process.env.NODE_ENV === "production" ? CLIENT_DIST : undefined,
	routes,
}: AppOptions = {}): Express {
	const app = express();
	const getAuth = createAuthProvider({
		appOrigin,
		secret: authSecret,
		logger,
		sendEmail,
		resetAnswerMs,
	});

	// A hop count, never `true`: with `true` a client could pick its own req.ip through X-Forwarded-For.
	app.set("trust proxy", trustProxyHops);

	// Better Auth reads the client IP from this header only. It is always overwritten with req.ip, so a client-sent
	// value never survives (ADR 0024).
	app.use((req, _res, next) => {
		if (req.ip) req.headers[CLIENT_IP_HEADER] = req.ip;
		else delete req.headers[CLIENT_IP_HEADER];
		next();
	});

	// -------------- Middleware -------------

	app.use(
		pinoHttp({
			logger,
			genReqId: () => randomUUID(),
			// Ours get the objects themselves, not pino's copies with the headers and the client's address
			wrapSerializers: false,
			serializers: { req: serializeRequest, res: serializeResponse, err: serializeError },
			customProps: (req) => traceFields(req.get("x-cloud-trace-context")),
			// A server fault at error level, everything else (4xx included) at info.
			customLogLevel: (_req, res, err) => {
				const isExpected = res.err instanceof HttpError && res.err.isExpected;
				return err || (res.statusCode >= 500 && !isExpected) ? "error" : "info";
			},
		})
	);
	app.use(helmet({ contentSecurityPolicy: { directives: CSP_DIRECTIVES } }));
	// No CORS middleware: the client is served from the same origin (the Vite dev server proxies /api).

	app.use("/api", limitTime(answerTimeoutMs));

	// Better Auth: sign-up, sign-in, sign-out, the session and account deletion (ADR 0024), on the paths the app uses
	// only. Its bodies are JSON within the same size limit as ours: it reads an already-parsed req.body, and without
	// this it would read any body of any size and type.
	const authPaths = AUTH_PATHS.map((p) => `/api/auth${p}`);
	const authJson = express.json({ limit: JSON_BODY_LIMIT });
	let authHandler: ReturnType<typeof toNodeHandler> | undefined;
	app.all(authPaths, async (req, res, next) => {
		// Express matches paths case-insensitively and with a trailing slash; Better Auth gets the exact paths only.
		if (!authPaths.includes(req.path)) return next();
		// A wrong method (e.g. GET /api/auth/sign-in/email) never reaches Better Auth: it would write a rate-limit row.
		if (
			req.method !==
			Object.entries(AUTH_METHODS).find(([p]) => p === req.path.slice("/api/auth".length))?.[1]
		)
			return next();
		if (hasOtherBody(req))
			return next(new HttpError(415, "unsupported_media_type", "Unsupported media type"));
		if (!hasUsableUrl(req)) return next(new HttpError(400, "bad_request", "Bad request"));
		if (!sendEmail && EMAIL_PATHS.some((p) => req.path === `/api/auth${p}`))
			return next(emailUnavailable("This server can't send emails"));
		if (req.path === "/api/auth/sign-up/email") {
			await requireOn("signUp", logger);
			if (res.headersSent) return; // as below
		}
		authJson(req, res, (err?: unknown) => {
			if (err) return next(err);
			if (res.headersSent) return; // it took too long (limitTime), and the client may try again
			// This runs in the body parser's callback, outside Express's own try: an error thrown here (getAuth() before
			// MongoDB has connected answers 503) would be uncaught and end the process, so it goes to next() instead.
			try {
				authHandler ??= toNodeHandler(getAuth());
			} catch (error) {
				return next(error);
			}
			authHandler(req, res).catch(next);
		});
	});

	// Sync and publishing carry whole protocols, so they get the larger limit. Their parser comes first; once it has
	// parsed the body, the global one skips it.
	const protocolPaths = [syncEndpoint.path, endpoints.publishToLibrary.path];
	app.use(protocolPaths, express.json({ limit: SYNC_LIMITS.serverBodyLimitBytes }));
	app.use(express.json({ limit: JSON_BODY_LIMIT }));

	if (process.env.NODE_ENV === "production") {
		app.use(compression());
	}

	// --------------- Routing ---------------

	// Every endpoint of the contract goes through route() (Origin check, session, input parsing, response check).
	const route = createRoute(app, {
		appOrigin,
		getAuth,
		limitRate: createRateLimiter(maxRequestsPerMinute),
		limitAnonymous: createRateLimiter(maxAnonymousRequestsPerMinute),
		checkResponses: process.env.NODE_ENV !== "production",
	});
	health.register(route, createIndexCheck(getAuth, logger));
	library.register(route, logger);
	syncRoute.register(route);
	routes?.(app);
	app.use("/api", notFound);

	// The client build. A browser keeps the files in /assets for good, because Vite puts a hash of the content in their
	// names. It asks again for all the others (`no-cache`; a 304 when nothing changed), so a deploy reaches everyone at
	// the next load (ADR 0031).
	if (clientDist) {
		const assets = express.static(path.join(clientDist, "assets"), {
			index: false,
			maxAge: "1y",
			immutable: true,
		});
		// A missing one is a 404, not the page: an old tab would run that as its script
		app.use("/assets", assets, notFound);
		const revalidate = { "Cache-Control": "no-cache" };
		app.use(express.static(clientDist, { setHeaders: (res) => void res.set(revalidate) }));
		app.get("/{*splat}", (_req, res, next) => {
			// A missing build is a server fault (500, logged at error level), not the 404 sendFile's ENOENT would give.
			// No ranges: every sendFile error becomes a 500 here, and an impossible range is the client's mistake.
			const options = { headers: revalidate, acceptRanges: false };
			res.sendFile(path.join(clientDist, "index.html"), options, (err) => {
				if (err) next(new Error(`Cannot serve the client build: ${err.message}`));
			});
		});
	}

	app.use(errorHandler);

	return app;
}
