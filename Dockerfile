# Too Many Tabs: one container serves the web client, the WebSocket rooms and the stats API.
# Stats live in SQLite at /data/toomanytabs.db, so mount a persistent volume at /data.

FROM node:22-bookworm-slim AS build
# better-sqlite3 compiles from source when no prebuilt binary matches, which needs
# python3, make and g++. Build stage only: the runtime image stays slim.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ARG GIT_SHA=dev
LABEL org.opencontainers.image.revision=$GIT_SHA
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8787 \
    TOOMANYTABS_DB=/data/toomanytabs.db
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server/index.js"]
