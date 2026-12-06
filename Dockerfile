# Container image for Google Cloud Run (also works on any container host).
# Build:  docker build -t linkpost-api .
# Run:    docker run -p 8080:8080 -e PORT=8080 -e PROJECT_ID=<id> -e CORS_ORIGINS=<origins> linkpost-api
# See docs/deploy-cloud-run.md.

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
# Cloud Run sets PORT (8080); the app reads it.
USER node
EXPOSE 8080
CMD ["node", "dist/main"]
