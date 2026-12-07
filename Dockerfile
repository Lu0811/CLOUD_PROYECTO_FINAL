# syntax=docker/dockerfile:1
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
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
ENV NEXT_TELEMETRY_DISABLED=1 DEPLOY_MODE=cloud
ARG NEXT_PUBLIC_API_URL=/api
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
COPY app ./app
COPY components ./components
COPY hooks ./hooks
COPY lib ./lib
COPY services ./services
COPY utils ./utils
COPY public ./public
COPY next.config.mjs next-env.d.ts tsconfig.json postcss.config.mjs ./
RUN npm run build
RUN npm prune --omit=dev --no-audit --no-fund

FROM security-base AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 DEPLOY_MODE=cloud WEB_HOST=0.0.0.0 WEB_PORT=3000
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY --chown=node:node package.json next.config.mjs server.mjs ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.WEB_PORT+'/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
