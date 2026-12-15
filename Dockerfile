FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY . .
RUN if test -f local/server.mjs; then \
      npm ci --include=dev --no-audit --no-fund && npm ci --prefix local/telegram --no-audit --no-fund && \
      node local/build.mjs && rm -rf node_modules local/telegram/node_modules; \
    else npm ci --omit=dev --no-audit --no-fund; fi

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app /app
RUN set -eu; extras=""; if test -f local/server.mjs; then extras="chromium chromium-sandbox xvfb xauth fonts-liberation"; fi; \
    apt-get update && apt-get install -y --no-install-recommends tini gosu ca-certificates $extras && rm -rf /var/lib/apt/lists/*
ENV HOME=/home/node
ENTRYPOINT ["/usr/bin/tini","-g","--"]
CMD ["sh","-ec","mkdir -p /app/.data && chown node:node /app/.data && chmod 700 /app/.data; if test -f local/server.mjs; then exec gosu node xvfb-run -a node railway-private.mjs; else exec gosu node node railway-private.mjs; fi"]
