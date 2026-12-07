# Stage 6.1 — Local production containers

Run from the repository root. This stack uses only synthetic credentials and data.
It does not load host `.env` files, publish MySQL/backend ports, mount Fog data,
contact AWS, or join Fog networks. Its MySQL data directory is disposable tmpfs.
Do not supply production credentials or override the database host.

```sh
docker compose -f compose.stage6.yaml build
docker compose -f compose.stage6.yaml up -d --wait --wait-timeout 180
docker compose -f compose.stage6.yaml run --rm --no-deps smoke
docker compose -f compose.stage6.yaml run --rm --no-deps regression
docker compose -f compose.stage6.yaml run --rm --no-deps proxy-check
node deploy/stage6/lifecycle.mjs
node --test serverless/ingestion/test/handler.test.js fog/test/sync.test.js fog/test/heartbeat.test.js
docker compose -f compose.stage6.yaml down
```

Open http://localhost:3300. Synthetic login: `admin_test` / `Clave-de-prueba-123`.
The init service bootstraps `stage6_runtime_test` on its first successful run;
subsequent runs retain the synthetic data using a bootstrap marker. Remove the
stack with `down` to discard tmpfs data and begin again. Validation runners use
`--no-deps` after startup; the lifecycle test restarts existing container IDs.
The regression runner recreates a separate `stage6_regression_test` database.
Images are `hr-stage6-frontend:local`, `hr-stage6-backend:local`, and a validation
image containing test tools. Both production Dockerfiles default to runtime targets.
Build the backend with repository root context: `docker build -f backend/Dockerfile .`.
Compose explicitly selects Linux ARM64; no AMD64 fallback was needed.

## Configuration contract

| Variable | Phase | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | Frontend build argument | Browser API prefix; keep `/api` for same-origin routing. Rebuild to change it. |
| `BACKEND_URL` | Frontend runtime | Upstream origin used by `server.mjs`, HTTP or HTTPS. Not exposed to browser. |
| `WEB_HOST`, `WEB_PORT` | Frontend runtime | Defaults `0.0.0.0:3000`. |
| `WEB_TRUST_PROXY` | Frontend runtime | Comma-separated trusted ingress IPs/CIDRs; unset ignores supplied forwarding headers. Future ALB subnet CIDRs must be configured with matching security groups. |
| `HOST`, `PORT` | Backend runtime | Container defaults `0.0.0.0:3001`. |
| `TRUST_PROXY` | Backend runtime | Express trusted ingress networks, including frontend and ALB paths; use actual subnet CIDRs in cloud, not a fixed hop count. |
| `FRONTEND_URL` | Backend runtime | Exact permitted browser origins, comma-separated. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Backend runtime | Inject secret externally; JWT sessions need no affinity or local files. |
| `DATABASE_URL` | Backend runtime | Existing RDS URL; `?ssl=true` enables verified TLS. Takes precedence over separate DB settings. |
| `DB_SSL_CA_PATH` | Backend runtime | Optional mounted PEM CA bundle for verified RDS TLS. Never bake credentials into images. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_POOL_SIZE` | Backend runtime | Separate connection settings, retained for local isolated MySQL. |
| `FOG_MONITORING_ENABLED`, `FOG_INGESTION_NODE_AUTH_JSON` | Backend runtime | Existing monitoring configuration; registry injected externally. |
| `FOG_MAIN_QUEUE_URL`, `FOG_DLQ_QUEUE_URL`, `AWS_REGION` | Backend runtime | Existing optional queue metrics; future ECS task role supplies AWS access. Unset locally. |

`NODE_ENV=production` and `DEPLOY_MODE=cloud` are defaults in both production
images. Backend defaults `FOG_INGESTION_ENABLED=false`; retain this in deployment.
Cloud mode runs no local biometric synchronization loop. Fog agents and Stage 5
ingestion remain separate. Shared Fog contracts and their ESM package scope are
included in the backend image, without an agent or SQLite database.

Frontend `/healthz` checks its own server; `/api/health` is backend liveness and
`/api/ready` additionally executes `SELECT 1` against MySQL. Docker checks use
frontend liveness and backend readiness. Future ALB target groups can use these
same paths. `/api/*` may route directly to backend at the ALB or pass through the
frontend proxy. Bearer JWT, cookies, query strings, and response cookies pass through.
TLS terminates at the future ALB; ingress trust and network rules must agree.

Both processes log to stdout/stderr and handle SIGTERM/SIGINT, draining HTTP and
closing Next/MySQL with a 25-second deadline. Configure a container stop timeout
above that deadline. Writable frontend cache and `/tmp` are ephemeral; no business
data or session is stored locally. Production dependency installs use `npm ci`
and lockfiles; Node base image uses the same pinned 24.23.0 digest as existing Fog.
The frontend retains the custom server and Webpack rather than Next standalone.

Before any future cloud rollout, apply migration `014_login_rate_limits.sql`
through the authorized database deployment process. Cloud login throttling now
uses this MySQL table so limits survive task replacement and are shared across
replicas. No production database migration has been executed in Stage 6.1.
Migration 009 now tolerates its absent optional legacy table when bootstrapping
an empty database; the test migration guard ignores SQL comments.

This block does not create ECS/ECR/ALB resources, issue certificates, validate
live RDS TLS connectivity, or exercise a real ALB. Those require later stages.
