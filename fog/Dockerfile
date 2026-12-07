FROM node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f
WORKDIR /app
# No installation, download or backend/credential copying is required.
COPY package.json ./
COPY src/ ./src/
COPY config/ ./config/
RUN mkdir -p /data && chown node:node /data && chmod 0700 /data
USER node
ENV NODE_ENV=production
STOPSIGNAL SIGTERM
ENTRYPOINT ["node", "src/cli.js"]
CMD ["serve"]
