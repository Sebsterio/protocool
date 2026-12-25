# The app as one image: the Express API, which also serves the client build (ADR 0009). CI builds and tests it (the
# `image` job, scripts/image-smoke.mjs). At run time it needs MONGO_URI, BETTER_AUTH_SECRET and APP_URL (README), and it
# listens on PORT. The Node version is .nvmrc's: the newest 26, as in CI, so each build brings its security fixes.
FROM node:26-trixie-slim AS base
WORKDIR /app
# npm ci needs the manifest of every workspace in the lockfile, the client's too
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
COPY shared/package.json shared/

FROM base AS client
# The tests' MongoDB isn't needed here
ENV MONGOMS_DISABLE_POSTINSTALL=1
RUN npm ci
COPY tsconfig.base.json ./
COPY shared shared
COPY client client
# What the app shows as its version. CI passes scripts/version.sh's.
ARG APP_VERSION
RUN VITE_APP_VERSION="$APP_VERSION" npm run client-build

FROM base AS dependencies
# Without "optional" too: Vitest, with Vite and TypeScript, is an optional peer dependency of better-auth
RUN npm ci --omit=dev --omit=optional -w server -w shared

FROM node:26-trixie-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies /app ./
# Node runs the TypeScript sources itself, so there is no build step for the server
COPY shared shared
COPY server server
# The page's ETag is its size and modification time. Don't set all times to one value (SOURCE_DATE_EPOCH with
# rewrite-timestamp): browsers would keep an old page of the same size.
COPY --from=client /app/client/dist client/dist
USER node
EXPOSE 5000
# Not `npm start`: npm would be the container's main process and get its stop signal
CMD ["node", "server/server.ts"]
