# Fog monitoring — Stage 4.8

Local implementation only. No AWS deployment or RDS migration was performed.

## Architecture and access

Existing Next.js session -> Administration / Monitoreo Fog -> staff JWT API ->
existing administrator role -> monitoring service -> MySQL snapshots/inbox.
Only administrators see the menu and can query monitoring. Node bearer credentials
cannot authorize staff queries. Browsers never connect directly to Fog or MySQL.

The monitoring page is a section of the existing `/` application, like Users and
Company, rather than a separate application. Sign in with an existing administrator
and select **Administración → Monitoreo Fog**. No development credentials were read.

GET `/api/fog/v1/monitoring/nodes`, `/summary`, `/activity` use existing staff JWT,
active-account/temporary-password rules and administrator authorization. Queries
return only registry identity allowlists, telemetry, aggregates and at most 20 recent
inbox acceptances, without tokens, hashes, worker IDs or raw payloads.

## Heartbeat contract

POST `/api/fog/v1/heartbeat` uses the existing HTTPS node authentication and an 8 KiB
body limit. Version 1 body contains `nodeId`, `branchId`, `deviceIds`, `agentVersion`,
`observedAt` (canonical UTC), `lastSuccessfulSync` (nullable persisted SQLite ACK
time), and `metrics`: `events`, `pending`, `accepted`, `blocked`, `rejected`.
Counters must be nonnegative safe integers and internally consistent. IDs must
match the credential's node/branch/device allowlist. No caller-supplied process
health or real-time offline counters are inferred.

The agent reuses SQLite counters; these survive restart. No process-local lifetime
counters are reported. A separate async loop reports every 30 seconds by default,
configured by `FOG_HEARTBEAT_INTERVAL_MS` (1000–3600000). It is enabled only with
existing `FOG_SYNC_ENABLED=true`, uses the same HTTPS endpoint base and token
provider, and has the same request timeout. Credential/TLS/network failures are
contained and do not suspend device processing or synchronization. Structured
heartbeat logs contain delivery outcome only. TLS verification stays enabled.

## Persistence and freshness

Additive migration `011_fog_monitoring.sql` creates `fog_node_snapshots`, one row
per node. It does not modify 009, 010, HR tables or authoritative rules. Receipt
timestamps come from MySQL UTC time. A strictly newer observation atomically replaces
the snapshot; equal/replayed/older observations neither replace metrics nor refresh
connectivity. Observations over 60 seconds in the future are rejected. Node clocks
must be synchronized; a clock regression can delay snapshot replacement.

Online means heartbeat received within `FOG_HEARTBEAT_FRESHNESS_MS` (default 90000); unreachable means older;
unknown means no compatible heartbeat. Unreachable is lack of confirmed cloud
reachability, not evidence that the agent stopped. The frontend polls every 15
seconds without overlapping cycles, cancels requests on unmount, and displays last
receipt, observation, age, stale flags and unknown values. Local sums explicitly
include last reports and identify stale/unavailable nodes. Central unique events,
simulation flags and pending final processing come from the inbox, independently of
reported local counts. Durable acceptance never means completed attendance/payroll.

## Reproduce

```bash
npm --prefix fog test
npm --prefix fog run test:cloud
npx tsc --noEmit
npm run build
```

`test:cloud` uses random credentials, ephemeral TLS, fresh isolated MySQL/tmpfs,
no published ports and the existing fail-closed DB guard. It now mounts migration
011 and reports heartbeats every second for the demonstration. It verifies three
online nodes, 300 central events, actual network disconnection of Lima, 100 new local
pending records, stale central telemetry, independent other nodes, reconnection,
automatic drain to 400 unique central rows, and fresh Lima metrics (200 local,
200 accepted, zero pending). It removes only its unique disposable project.

The automated disconnection commands are in `test/cloud/run-integration.mjs`:
`docker network disconnect <project>_lima-link <lima-container>` and the matching
`docker network connect`. During disconnection, use the project's existing CLI:

```bash
docker compose --env-file /dev/null -p <project> -f fog/compose.sync-test.yaml exec -T lima node src/cli.js status
```

The harness supplies temporary configuration in memory; it is not a permanent stack
or interactive HR login environment. For a persistent local presentation, provision
the existing local HR authentication/database environment with migration 010/011,
registry and HTTPS endpoint; do not reuse production environment files. Choose a
heartbeat interval/freshness window appropriate to the presentation. Do not add fake
connection toggles or generator endpoints to the dashboard.

## Deployment preparation and boundaries

Explicit approval is still required for live operations. After backup and review,
apply only migration 011 to the existing approved database, grant runtime SELECT /
INSERT / UPDATE on snapshots, deploy backend/frontend through the existing workflow,
and enable the existing ingestion registry/configuration. No new resources, Terraform
changes, AWS SDK or dependencies are needed. Disable heartbeat by disabling sync
if rolling back; keep snapshots for review. Ingestion 010 remains independently
valid. No application-local persistent state is introduced into Express/Next.js.
The service can move to Lambda or Fargate; queue acceptance and final processing
remain separate. No Stage 5/6 implementation is included.

Known limits: branch labels
are configured branch identifiers, not authoritative HR names. Node clock drift
requires operational correction. Counters are snapshots, not a history, alerting
system or performance benchmark. Separate API reads may observe slightly different
instants. No live AWS or production authentication test is claimed.

## Verification results

* 37/37 Fog tests passed, including all original 36 and heartbeat failure containment.
* 11/11 isolated HTTPS/MySQL tests passed (original 9 plus telemetry and monitoring
  authorization). Staff authorization transport tests use an injected isolated staff
  adapter; production routes reuse the unchanged existing JWT/admin middleware.
* Offline three-node Compose validation passed, including 54 invalid records,
  independent volumes, restart/recreation and actual network isolation.
* Online integration reached 400 unique records and verified stale/fresh Lima
  telemetry during actual network interruption and recovery.
* TypeScript passed. Production build passed using `npx next build --webpack`.
  Default Turbopack build failed because the environment denied its helper-port
  binding; the Webpack build compiled and generated the application successfully.
* Browser smoke was attempted, but the computer-use service reported
  “The browser access host is unavailable”. No screenshots or visual verification
  are claimed. The temporary local Next.js server was stopped.

Metric age is measured from observation time as well as receipt time. An old first
report can establish reachability without making its metrics current. Node clock
skew therefore affects freshness of counters, not server receipt timestamps.
