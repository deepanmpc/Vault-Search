# VaultSearch API — multi-stage build on Debian slim (glibc).
# Alpine/musl is not used: onnxruntime-node ships glibc binaries only, so the
# app fails to load on Alpine (see the Transformers.js musl issue in docs/docker.md).
# Stage 1 installs production dependencies from the root lockfile.
# The server workspace has its own package.json, so copy the workspace manifests first.

FROM node:20-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm ci --omit=dev

FROM node:20-slim AS runtime
ENV NODE_ENV=production \
    PORT=5000 \
    MODEL_CACHE_DIR=/app/model-cache
WORKDIR /app/server

# Copy only what the runtime needs: production node_modules, server source, scripts.
COPY --from=deps /app/node_modules /app/node_modules
COPY server/package.json ./package.json
COPY server/src ./src
COPY server/scripts ./scripts
RUN mkdir -p /app/uploads /app/model-cache \
    /app/node_modules/@huggingface/transformers/.cache && \
    chown -R node:node /app/uploads /app/model-cache \
    /app/node_modules/@huggingface/transformers/.cache

USER node
EXPOSE 5000
VOLUME ["/app/uploads", "/app/model-cache"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]

# Opt-in variant with models baked in (about 690 MB bigger, fast first request):
#   docker build --target runtime-prefetched --build-arg PREFETCH_MODELS=true -f server/Dockerfile .
# In Compose, set the server build target to runtime-prefetched to use it.
FROM runtime AS runtime-prefetched
COPY --from=prefetch /app/model-cache /app/model-cache

# Optional stage: downloads both models into /app/model-cache.
# Only the runtime-prefetched stage needs it. The default build uses the
# 'runtime' stage above and never builds this stage.
FROM node:20-slim AS prefetch
WORKDIR /app/server
COPY --from=deps /app/node_modules /app/node_modules
COPY server/package.json ./package.json
COPY server/scripts ./scripts
ENV MODEL_CACHE_DIR=/app/model-cache
RUN node scripts/prefetch-models.js
