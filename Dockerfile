FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY package.json package-lock.json ./
COPY agent/package.json agent/package-lock.json ./agent/
RUN npm ci --omit=dev --no-audit --no-fund \
    && npm ci --prefix agent --include=dev --no-audit --no-fund

COPY --chown=node:node lib ./lib
COPY --chown=node:node agent/src ./agent/src
COPY --chown=node:node agent/tsconfig.json ./agent/tsconfig.json

USER node
CMD ["./agent/node_modules/.bin/tsx", "agent/src/main.ts", "start"]
