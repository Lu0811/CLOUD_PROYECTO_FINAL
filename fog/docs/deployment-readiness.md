# Stage 4.8 deployment readiness

Local review only: no AWS commands, Terraform plan/apply/destroy, RDS connection,
Git mutations or deployment were performed. Existing Stage 4.8 changes are retained.

## Corrections and infrastructure decision

The standard `npm run build` now explicitly uses Webpack. Turbopack failed while
binding its helper port in the restricted execution environment; Webpack compiled
the same application successfully. This supports an environment-specific limitation,
not proof of a Turbopack application defect. The EC2 installer already invokes
`npm run build`, so it now uses the verified command without a separate manual flag.

The backend installer now preserves `FOG_HEARTBEAT_FRESHNESS_MS` along with
`FOG_INGESTION_ENABLED` and `FRONTEND_URL`. Invalid freshness fails before replacing
runtime.env. Valid range is 1000–3600000 ms. No token values are persisted there.

No Terraform correction is required by Fog. Existing Terraform already provides
EC2 -> RDS security-group access, EC2 outbound TLS, an instance role with scoped
GetSecretValue on the existing backend secret and read access to backend/frontend
artifact prefixes. Existing public HTTPS/proxy configuration is reused. Fog requires
no direct MySQL ingress, new IAM action, variable/output, service, instance or state.
Existing RDS CloudWatch export settings remain unchanged: this monitoring feature
uses application snapshots, not a new CloudWatch pipeline. No new logging resource
is needed. Terraform validation is not claimed because no Terraform file changed.
This is a source/configuration review, not a live drift or IAM verification.

## Packaging and future compatibility

`deploy/ec2/deploy.py` includes all backend/src JS, including monitoring routes and
services, plus fog/package.json and both pure shared contract modules. Frontend
packaging includes app, components, services and configuration, including
FogMonitoringView. Environment files, local SQLite state, credentials, tests and
production migrations are excluded. Migrations are an explicit separate DBA step.
The current release supports node auth through hashed `FOG_NODE_AUTH` in the existing
Secrets Manager document, loaded only into memory by start-backend.mjs. Preserve
all unrelated secret values when provisioning the registry.

Fog remains independent of AWS SDK/MySQL/Express. Ingestion uses injected transport
and repository boundaries. ACK means durable acceptance, not final HR processing;
stable IDs and central uniqueness support idempotent effects under SQS redelivery.
Lambda needs a new transport/composition adapter and future queue-backed acceptance,
not a Fog rewrite. Express/Next can be containerized later with external configuration,
secrets and MySQL state; no new application dependency on EC2 files or systemd exists.
Existing `/api/health` is a liveness endpoint suitable for HTTP probes; production
readiness checks and ALB health policy must additionally account for database access
and migrations during Stage 6. No Stage 5/6 resources are implemented.

## Database procedure — approval required before live use

010 and 011 are additive MySQL 8 / InnoDB migrations using native JSON and
utf8mb4_0900_bin; the disposable integration database uses MySQL 8.4. Migration 010
adds inbox/identifier tables; 011 adds latest snapshots. Apply in that order. Never
run schema.sql, all migrations via glob, or migration 009 against production for Fog.

1. Approve an RDS backup/recovery point and restoration procedure. Record backend
   artifact and node SQLite backup information. Review available storage/maintenance
   window. No backup operation has been performed by this review.
2. Use a protected DBA MySQL login-path configured by the operator, TLS identity
   verification and the existing trusted RDS CA. Commands below are instructions,
   not executed operations:

```bash
mysql --login-path=approved-fog-dba --ssl-mode=VERIFY_IDENTITY \
  --ssl-ca="$RDS_CA_FILE" --database=sistema_rrhh \
  -e 'SELECT VERSION(); SHOW TABLES LIKE "fog_%";'
```

3. For preexisting tables, inspect `SHOW CREATE TABLE fog_ingested_events`,
   `fog_event_identifiers`, `fog_node_snapshots` and compare with 010/011: column
   types/collations/nullability, primary keys, unique source/receipt indexes, FK,
   contract CHECK and processing enum. Stop on any mismatch; IF NOT EXISTS does
   not reconcile drift. If tables are absent, proceed with approved creation.

```bash
mysql --login-path=approved-fog-dba --ssl-mode=VERIFY_IDENTITY \
  --ssl-ca="$RDS_CA_FILE" --database=sistema_rrhh < database/migrations/010_fog_ingestion.sql
mysql --login-path=approved-fog-dba --ssl-mode=VERIFY_IDENTITY \
  --ssl-ca="$RDS_CA_FILE" --database=sistema_rrhh < database/migrations/011_fog_monitoring.sql
```

4. Repeat SHOW CREATE verification after execution. These migrations are safe to
   repeat only after confirming schema compatibility; no existing data is modified
   by their CREATE IF NOT EXISTS statements. MySQL DDL may auto-commit, so a surrounding
   transaction is not a rollback strategy. The runtime needs SELECT/INSERT on inbox
   and aliases, and SELECT/INSERT/UPDATE on snapshots; use DBA DDL privileges only
   for migrations. Existing authentication separately requires its existing HR grants.
5. Enable registry/configuration and deploy reviewed artifacts only after approval.
   Verify liveness, login, scoped heartbeat and dashboard; retain tables/data if
   rolling back application behavior. Disable ingestion/sync and restore prior code
   rather than dropping data. SQLite v2 rollback limitations remain in cloud-sync.md.

## Exact isolated manual demonstration

Prerequisites: the documented Node runtime, Docker, OpenSSL, root and backend npm
packages installed. Use ports 3100, 3433, 3444 and 33060 exclusively for this demo.
No production credentials or environment files are required or loaded.

```bash
node deploy/local/fog-demo.mjs
```

The launcher creates a unique temporary directory (0700), disposable MySQL/tmpfs
with only a loopback published port, code copies without `.env`, a local TLS cert,
random credentials (0600), real HR authentication, three Fog agents and Next.js.
It initializes only its fresh local database and generates 100 synthetic events per
node. It prints the temporary workspace and credential-file path, never passwords.
In another terminal, substitute the printed directory:

```bash
cat /printed/temporary/workspace/credentials.txt
```

Open `http://127.0.0.1:3100`, sign in as `demo_admin` using that password and select
Administración → Monitoreo Fog. Expect three recent heartbeats, 300 central unique
simulated events, 300 reported local events and zero pending after synchronization.
Log out and sign in as `demo_rrhh`: the menu is absent and monitoring requests return
403. An unauthenticated request returns 401.

For a visible endpoint outage, use the printed Lima PID and workspace. This changes
only the disposable agent's target to a closed loopback port: actual HTTPS delivery
fails, but this is an endpoint outage rather than a Docker network disconnection.
The existing `npm --prefix fog run test:cloud` separately verifies actual network
link disconnection and recovery.

```bash
cd /printed/temporary/workspace
node lima-operations.mjs offline ORIGINAL_LIMA_PID
```

Keep that terminal open; it prints the replacement Lima PID. In another terminal:

```bash
cd /printed/temporary/workspace
node lima-operations.mjs generate
node lima-operations.mjs status
```

The CLI reports 200 local events and 100 pending. After 10 seconds plus one UI poll
(up to 15 seconds), Lima becomes unreachable; its displayed metrics are marked
stale and must not be interpreted as live. Other nodes remain online. Stop the
foreground offline agent with Ctrl-C. Restart from a new terminal using the latest
PID only if still alive, or directly use the protected generated environment:

```bash
node --input-type=module -e 'import {readFileSync} from "node:fs";import {spawn} from "node:child_process";const env=JSON.parse(readFileSync("lima-env.json"));spawn(process.execPath,["fog/src/cli.js","serve"],{env,stdio:"inherit"})'
```

After reconnection, expect 400 unique central events and Lima reporting 200 accepted,
zero pending and a fresh heartbeat. Stop manually started agents first, then Ctrl-C
in the original launcher terminal to stop its children and remove only its unique
container, credentials and temporary workspace. Unexpected termination may require
manual removal of that printed unique Docker container; never use global prune.

## Focused verification and remaining gates

The real `npm run build` succeeded. Installer syntax and isolated runtime-file
preservation checks passed, including invalid-input preservation. The demo launcher
was started against disposable MySQL and synchronized three nodes to 300 events.
The real HR authentication check passed: administrator 200, RRHH 403, anonymous
401; the summary returned three online nodes and 300 unique events. Next.js
responded HTTP 200. The demo was then stopped and removed.
Previous Stage 4.8 test results remain valid; the expensive integration suite was
not repeated for deployment-only corrections. Manual visual acceptance and live
AWS migration/deployment approval remain gates before Stage 4.9. No live capacity,
reverse-proxy, drift or RDS version verification is claimed.
