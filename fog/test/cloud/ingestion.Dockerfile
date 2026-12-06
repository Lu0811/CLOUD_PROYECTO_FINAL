FROM node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
WORKDIR /app
COPY backend/src/fog/ backend/src/fog/
COPY backend/src/routes/fogRoutes.js backend/src/routes/fogRoutes.js
COPY backend/src/routes/fogMonitoringRoutes.js backend/src/routes/fogMonitoringRoutes.js
COPY backend/test/fog/ backend/test/fog/
COPY fog/package.json fog/package.json
COPY fog/src/ fog/src/
USER node
ENTRYPOINT ["node", "backend/test/fog/support/server.js"]
