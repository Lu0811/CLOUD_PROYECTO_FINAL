# syntax=docker/dockerfile:1
# Repository root is the build context; Fog contracts are shared with Express.
FROM node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS security-base
# Targeted Debian security backports; fail rather than silently change versions.
RUN apt-get update \
 && apt-get install -y --no-install-recommends --only-upgrade \
    libpam0g=1.5.2-6+deb12u3 \
    libpam-modules=1.5.2-6+deb12u3 \
    libpam-modules-bin=1.5.2-6+deb12u3 \
    libpam-runtime=1.5.2-6+deb12u3 \
    zlib1g=1:1.2.13.dfsg-1+deb12u1 \
 && rm -rf /var/lib/apt/lists/* \
 && find /usr /bin /sbin -xdev -type f \( -perm -4000 -o -perm -2000 \) -exec chmod a-s {} +
# glibc gettext mitigation: do not accept caller-controlled locale catalogs.
ENV LC_ALL=C LANG=C LANGUAGE=C

FROM security-base AS dependencies
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM security-base AS app
WORKDIR /app/backend
ENV NODE_ENV=production DEPLOY_MODE=cloud HOST=0.0.0.0 PORT=3001 FOG_INGESTION_ENABLED=false
COPY --from=dependencies --chown=node:node /app/backend/node_modules ./node_modules
COPY --chown=node:node backend/package.json ./
COPY --chown=node:node backend/src ./src
COPY --chown=node:node fog/package.json /app/fog/package.json
COPY --chown=node:node fog/src/contracts /app/fog/src/contracts
COPY --chown=node:node backend/config/rds-global-bundle.crt /app/certs/rds-global-bundle.crt
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/ready').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "src/server.js"]

FROM app AS validation
COPY --chown=node:node backend/test ./test
COPY --chown=node:node database /app/database
COPY --chown=node:node deploy/stage6 /app/deploy/stage6

COPY --chown=node:node serverless/ingestion/src/handler.js /app/serverless/ingestion/src/handler.js
COPY --chown=node:node serverless/ingestion/package.json /app/serverless/ingestion/package.json
COPY --chown=node:node serverless/consumer/src/handler.js serverless/consumer/src/processing.js /app/serverless/consumer/src/
COPY --chown=node:node serverless/consumer/package.json /app/serverless/consumer/package.json
COPY --chown=node:node fog/src/adapters/simulated-device.js fog/src/adapters/device-adapter.js /app/fog/src/adapters/
COPY --chown=node:node fog/config/workers.example.json /app/fog/config/workers.example.json

FROM app AS runtime
