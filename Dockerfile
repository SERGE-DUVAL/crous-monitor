# CROUS Monitor — one container: API + Telegram bot + dashboard.
# Works on Railway, Northflank, Fly.io or any Docker host.
# Mount a persistent volume on /app/backend/data (SQLite database).

FROM node:22-bookworm-slim AS build
WORKDIR /app
# better-sqlite3 falls back to compiling from source if no prebuilt binary matches.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/backend/package.json ./backend/
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/frontend/dist ./frontend/dist
# Runs as root on purpose: Railway mounts volumes owned by root, so a non-root
# user could not write the SQLite database.
RUN mkdir -p /app/backend/data /app/backend/logs
WORKDIR /app/backend
EXPOSE 3000
CMD ["node", "dist/index.js"]
