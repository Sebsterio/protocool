# The daily backup (ADR 0021): mongodump, and backup.mjs, which stores its result. scripts/setup-gcp.sh builds it and
# makes it a Cloud Run job; CI tests it (scripts/backup-smoke.mjs). It also has mongorestore, for
# scripts/restore-test.sh. The base is the app's (Dockerfile).
FROM scratch AS tools
# From https://downloads.mongodb.org/tools/db/release.json
ADD --checksum=sha256:6c6d3905f98937168c33ea09bdab733156d653bfe196cad2479204f5337b216f \
	https://fastdl.mongodb.org/tools/db/mongodb-database-tools-debian13-x86_64-100.20.1.deb /tools.deb

FROM node:26-trixie-slim
# The certificates are for mongodump's connection to Atlas
RUN --mount=from=tools,source=/tools.deb,target=/tmp/tools.deb \
	apt-get update \
	&& apt-get install -y --no-install-recommends ca-certificates /tmp/tools.deb \
	&& rm -rf /var/lib/apt/lists/* \
	&& cd /usr/bin && rm bsondump mongoexport mongofiles mongoimport mongostat mongotop
COPY backup.mjs /app/
USER node
CMD ["node", "/app/backup.mjs"]
