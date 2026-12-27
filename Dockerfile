# Multi-stage production container for FloCafe standalone mode (POS API :3001, KDS :3002, Waiter :3003).
# Uses Debian slim (glibc) so better-sqlite3 uses its shipped Linux N-API prebuild with no native compiler.

FROM node:22-bookworm-slim AS builder
WORKDIR /app

# Install root and frontend dependencies using lockfiles (skip Electron binary download).
COPY package.json package-lock.json .npmrc ./
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN npm ci --ignore-scripts --no-audit --no-fund && \
    npm --prefix frontend ci --no-audit --no-fund

# Copy source and build backend (dist/) + static frontend (frontend/out/).
COPY tsconfig.json ./
COPY dev-server.js ./
COPY main ./main
COPY shared ./shared
COPY scripts ./scripts
COPY frontend ./frontend
RUN rm -rf frontend/e2e frontend/playwright*.config.ts && npm run build && npm run build:frontend

FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3001 \
    KDS_PORT=3002 \
    SERVER_APP_PORT=3003 \
    FLO_DEV_USER_DATA=/data

# Copy production runtime dependencies, compiled backend, static frontend, and tax packs.
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && \
    mkdir -p /data && chown -R node:node /data /app

COPY --from=builder --chown=node:node /app/dev-server.js ./dev-server.js
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/frontend/out ./frontend/out
COPY --from=builder --chown=node:node /app/main/tax-packs ./main/tax-packs

USER node
VOLUME ["/data"]
EXPOSE 3001 3002 3003

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dev-server.js"]
