# Cloud ingestion and synchronization — Stages 4.6–4.7

Implemented and verified locally only. No AWS deployment, RDS connection, production
migration, Terraform operation or Stage 4.8 execution is part of this change.
All workers and device records in the tests are fictitious.

## Component boundaries

```mermaid
flowchart LR
  subgraph Fog node
    D[Device adapter / simulator] --> P[Preliminary local processor]
    P --> S[(SQLite events + outbox)]
    S <--> W[Sync worker / fenced leases]
    W --> H[Configurable HTTPS adapter]
    C[Per-node token file] --> H
  end
  H --> R[Express HTTPS ingestion route]
  R --> A[Node authentication and scope]
  A --> I[Transport-neutral ingestion service]
  I --> V[Shared version 1 event validation]
  I --> M[Injected MySQL repository]
  M --> DB[(Dedicated central inbox)]
  DB -. future authoritative processing .-> HR[Attendance / payroll]
  F[Future API Gateway / Lambda] -. replaces transport .-> I
  Q[Future durable SQS acceptance] -. replaces acceptance repository .-> I
```

The Fog core has no Express, MySQL, EC2 or AWS SDK imports. Device adapters, local
processing, storage and transport are separate. The backend reuses the Fog event
contract rather than duplicating normalization. The ingestion service and node
authenticator receive dependencies; only the route imports Express, only the
repository executes SQL, and runtime composition imports the existing pool.
Nothing inserts workers, attendance or payroll records. The existing backend's
singleton device model and pending migration 009 are not extended or reused:
the inbox retains opaque node/branch/device/worker IDs without authoritative HR FKs.

## HTTP contract

`POST /api/fog/v1/events/batch`, HTTPS, `Authorization: Bearer <keyId.secret>`,
`Content-Type: application/json`. Maximum **100 events** and **512 KiB** decoded body.
The Fog adapter also limits responses to 1 MiB and refuses redirects.

```json
{
  "contractVersion": 1,
  "nodeId": "fog-arequipa",
  "branchId": "arequipa",
  "events": [{
    "event": {
      "contractVersion": 1,
      "eventId": "event-demo-001",
      "nodeId": "fog-arequipa",
      "branchId": "arequipa",
      "deviceId": "sim-arequipa",
      "workerId": "worker-demo-001",
      "sourceId": "source-demo-001",
      "occurredAt": "2026-12-07 08:00:00",
      "sourceTimezone": "America/Lima",
      "occurredAtUtc": "2026-12-07T13:00:00.000Z",
      "payload": {"simulated": true, "direction": "entry"}
    },
    "payloadHash": "<canonical-payload-sha256>",
    "contentHash": "<canonical-envelope-content-sha256>",
    "localResult": {"preliminary": true, "processorVersion": 1}
  }]
}
```

The example hashes are placeholders; callers use `toSubmission()` in
`src/contracts/ingestion.js`, which delegates to `normalizeEvent()`. Payload and
immutable event content are hashed separately. The content hash excludes the
allocated event ID, allowing source deduplication with a newly allocated ID. Local
results remain separate preliminary metadata; the first accepted result wins.
Hashes detect conflict/integrity mismatch; they are not an additional signature.
TLS and the node token authenticate the sender. Unknown envelope extension fields
are not part of version 1; original device data belongs inside `payload`.

Successful batch handling returns HTTP 200, including partial failures:

```json
{
  "contractVersion": 1,
  "results": [{
    "index": 0,
    "eventId": "event-demo-001",
    "status": "accepted",
    "retryable": false,
    "processingStatus": "pending",
    "receipt": {
      "contractVersion": 1,
      "eventId": "event-demo-001",
      "nodeId": "fog-arequipa",
      "canonicalEventId": "event-demo-001",
      "acceptance": "durable",
      "receiptId": "<uuid>",
      "acceptedAt": "2026-12-07T13:01:00.000Z"
    }
  }]
}
```

| Outcome | Representation |
|---|---|
| Newly committed event | `accepted`, durable receipt. |
| Identical ID or source replay | `duplicate`, original canonical receipt, requested `eventId`. |
| Existing identity with changed content | `rejected`, `EVENT_CONFLICT`, `retryable:false`, no receipt. |
| Invalid event/hash or event scope | `rejected`, `INVALID_EVENT` / `NODE_SCOPE_MISMATCH`, no receipt. |
| Database unavailable / transaction failure | `retry`, `INGESTION_UNAVAILABLE`, `retryable:true`, no receipt. |
| Invalid batch/version/duplicate batch IDs | HTTP 400 before persistence. |
| Invalid node credential / batch identity | HTTP 401 / 403. |
| Body too large / insecure request | HTTP 413 / 426. |

Each event commits independently; a batch is intentionally not atomic. A 200 alone
never acknowledges local records. No final attendance outcome is returned.

## Node credentials and authorization

`backend/config/fog-nodes.example.json` contains placeholders only. Runtime registry
entries bind `keyId` to one `nodeId`, one `branchId` and an allowlist of `deviceIds`.
The backend stores SHA-256 digests of full high-entropy tokens, compares fixed-size
digests with `timingSafeEqual`, and uses a dummy digest for unknown key IDs.
These machine tokens are independent of existing user JWT authentication.

Generate credentials offline, outside the repository (no AWS or database access):

```bash
credential_dir=$(mktemp -d /private/tmp/hr-fog-keys.XXXXXX)
node backend/scripts/create_fog_node_key.js \
  --key-id arequipa --node-id fog-arequipa --branch-id arequipa \
  --device-id sim-arequipa --output-dir "$credential_dir"
```

The directory is 0700; `arequipa/node.token` and `registry.json` are 0600, created
without overwriting existing files. Distribute only the token to that node, using a
protected channel and read-only secret mount. Keep the hashed registry at the
backend. The script does not print token values. Do not put either real registry or
tokens into Git, shell history, URLs or logs. Fog's `/secrets/` directory is ignored,
but outside-repository provisioning and secret mounts are preferred.

One or two hashes per key allow rotation: add the replacement hash, restart/reload
the backend registry, replace the node token file atomically, verify synchronization,
then remove the old hash and restart the backend. `FOG_SYNC_TOKEN_FILE` is reread on
every request. After an authentication hold, explicitly resume affected events.
Fog never receives AWS credentials or database credentials.

## Central persistence

Additive migration `database/migrations/010_fog_ingestion.sql` targets MySQL 8 with
case-sensitive identifier collation. It creates only:

* `fog_ingested_events`: primary event ID; unique SHA-256 source key over
  `[nodeId, deviceId, sourceId]`; identities; contract version; original and normalized
  timestamps; canonical envelope JSON retaining original payload; payload/content
  hashes; first local result JSON; explicit `simulated`; unique receipt ID; durable
  ingestion timestamp; `processing_status` default `pending`, with future
  `processed`, `failed`, `dead_letter` states.
* `fog_event_identifiers`: unique submitted ID -> canonical event FK. This also
  reserves an acknowledged alias so it cannot later be reused with changed content.

Transactions use READ COMMITTED, unique constraints and locking reads. Duplicate
insertion/deadlock/lock-wait races are retried at most five times. Only a successful
COMMIT returns an acceptance receipt. A lost/ambiguous COMMIT reply leaves the
sender retrying; the unique constraints recover the existing canonical record.
No migration runner automatically applies this file to production.

`simulated` is derived from the original payload and retained independently. It is
not trusted evidence that an arbitrary caller's payload is real. A future consumer
must explicitly separate simulation from authoritative data and resolve HR IDs.

## Synchronization and local durability

```mermaid
sequenceDiagram
  participant P as Local processor
  participant S as SQLite
  participant W as Sync worker
  participant H as HTTPS ingestion
  participant M as MySQL inbox
  P->>S: Atomic event + outbox persistence
  W->>S: Claim eligible records with expiring owner lease
  W->>H: Versioned batch + node token
  H->>M: Per-event validate / deduplicate / INSERT
  M-->>H: COMMIT or existing committed record
  H-->>W: Per-event durable receipt or explicit error
  alt Matching durable receipt
    W->>S: Fenced acknowledge; preserve original event
  else Timeout / lost ACK / retryable failure
    W->>S: Persist backoff and release lease
  else Permanent conflict / authentication / retry threshold
    W->>S: Hold event for investigation; never discard
  end
```

SQLite schema v2 adds `outbox_delivery` without rewriting version 1 events/outbox.
Opening a v1 file upgrades transactionally, including accepted records. Unknown
future versions fail closed. The original outbox status remains
`pending|retry|accepted`; delivery state is independently `active|blocked|rejected`.
`storage.pending` counts every non-accepted record, including held records;
`delivery` counters distinguish actionable/blocked/rejected work.

Single-flight per worker plus atomic SQLite batch claims prevent competing workers
from mutating the same active lease. Leases expire after request timeout + 5 seconds;
all receipt/failure updates check ownership. A stale worker cannot overwrite a newer
claim. Crash recovery waits for lease expiry. Short synchronous SQLite transactions
remain on the local processing path; no network request is awaited by the processor.

Exponential backoff uses 50–100% jitter, a configurable cap and bounded `Retry-After`
(maximum one day). Retry schedule and consecutive count survive process restart.
HTTP 408/425/429 and 5xx retry. HTTP 401/403/404/413/426 and missing token files block
for operator correction; other permanent errors reject. At the configured retry
threshold, the event is blocked with its sanitized last cause preserved. No raw
network exception or credential is logged. HTTP 413/local oversize requires reducing
the configured batch; batches are count-based, not automatically byte-split.

Use the existing node identity/database configuration with:

```bash
node fog/src/cli.js status
node fog/src/cli.js held
node fog/src/cli.js resume --event-id '<held-event-id>'
node fog/src/cli.js sync once
```

`resume` resets consecutive retries, retains cumulative attempts and original data.
Correct credentials/configuration or investigate a conflict before resuming.
`serve` and `poll` run synchronization independently of device polling; `generate`,
`once`, `status` do not implicitly transmit. Shutdown aborts requests, releases
claims and then closes SQLite. Structured completion logs report counters only.

| Setting | Default / requirement when enabled |
|---|---|
| `FOG_SYNC_ENABLED` | `false`; only explicit `true` enables transport. |
| `FOG_SYNC_URL` | Required HTTPS URL; no embedded credentials, query or fragment. |
| `FOG_SYNC_TOKEN_FILE` / `FOG_SYNC_TOKEN` | Exactly one; protected file preferred. |
| `FOG_SYNC_BATCH_SIZE` | 50, range 1–100. |
| `FOG_SYNC_INTERVAL_MS` | 1000. |
| `FOG_SYNC_TIMEOUT_MS` | 10000. |
| `FOG_SYNC_RETRY_BASE_MS` / `FOG_SYNC_RETRY_MAX_MS` | 1000 / 60000. |
| `FOG_SYNC_MAX_ATTEMPTS` | 20; threshold holds rather than discards. |
| Backend `FOG_INGESTION_ENABLED` | Disabled unless exactly `true`. |
| Backend `FOG_INGESTION_NODE_AUTH_JSON` | JSON array of hashed node registry entries. |

TLS verification is always enabled. For a private CA, provide the actual trusted
CA using Node's supported `NODE_EXTRA_CA_CERTS`; never disable verification.

## Reproducible isolated tests and networking

From the repository root with the documented Node runtime, Docker Compose and
OpenSSL available:

```bash
npm --prefix fog test
npm --prefix fog run test:compose
npm --prefix fog run test:cloud
```

The standard `compose.yaml` is unchanged: three independent volumes and
`network_mode: none`, synchronization disabled. Its checks still exercise replay,
54 invalid records, restart/recreation, independent operation and actual failed
external TCP probes. This is genuine network isolation, not a simulation flag.

The separate `compose.sync-test.yaml` creates a unique disposable project: three
Fog nodes with independent volumes; an HTTPS Express test server; and MySQL 8.4
on tmpfs. No host ports are published. Each node has its own internal link network
to ingestion; MySQL is on a separate internal network reachable only by ingestion.
The harness creates a two-day ephemeral CA/certificate and random node/database
credentials in a protected temporary directory; no secret is printed. Images may
need Internet on first build; service networks have no external access.

The new backend tests never import the production app, pool, dotenv or environment
files. Before connecting, `isolatedPool()` requires NODE_ENV=test, an isolation flag,
literal host `mysql`, database `fog_ingestion_test`, user `fog_test`, a random marker
and test password, and rejects any supplied `DATABASE_URL` or `DB_HOST`. It then
verifies the unique marker table before using the pool. This is defense in depth
alongside isolated Compose networks and fresh MySQL storage. Existing unrelated
backend integration tests are not invoked. Compose uses `--env-file /dev/null`.

Actual acceptance evidence:

* 36/36 Fog unit tests passed on macOS Node 26.12.1 and on Linux ARM64
  Node 24.23.0 with networking disabled, retaining the original 28 cases. New cases cover partial
  receipts, persistent retries/reopen, manual holds, separate SQLite connections,
  stale-owner fencing, TLS URL enforcement, mocked timeouts/network errors,
  429/503, Retry-After, malformed receipts and real v1 data upgrade.
* Offline credential provisioning was verified separately: correct SHA-256 digest,
  directory 0700, both files 0600, overwrite refused, temporary keys removed.
* 9 isolated ingestion tests passed against real HTTPS/MySQL: auth and identity
  scopes, hashes/contract/body/batch limits, independent-connection visibility after
  commit, eight concurrent replays, aliases/conflicts, partial acceptance, forced
  pre-commit failure, rotation and fail-closed configuration.
* One of those nine tests destroys the actual HTTPS socket **after** MySQL COMMIT.
  The real worker retries and obtains the original receipt with one central row.
* Three nodes initially retain 100 events each with synchronization disabled and
  zero central rows. Enabling synchronization produces 300 central unique rows and
  zero pending valid records; all 300 local originals remain.
* The harness executes actual `docker network disconnect` on Lima's link without
  stopping its container. Lima persists 100 new local events, with 100 pending;
  central count stays 300. Arequipa/Cusco remain active and safely replay their
  existing records. `docker network connect` restores Lima, which drains
  automatically to 400 central unique rows and zero pending. Further replay and
  Lima restart retain 400 central rows and Lima's 200 local accepted records.

The command prints PASS evidence and removes only its own labelled project
containers/networks/volumes and temporary certificates. Build images/cache may
remain; no global prune is run. The outage scenario is automated inside
`test/cloud/run-integration.mjs`; it uses project-specific network/container IDs.
No live EC2/RDS validation or performance benchmark is claimed.

## Proposed deployment plan — NOT EXECUTED

These are review instructions, not authorization to execute. Obtain explicit
approval before any live AWS operation. No additional AWS resources are needed.

1. Review this diff and isolated results; inventory the current backend release,
   Nginx route, RDS version/collation and least-privilege account grants without
   exposing secrets. Confirm an operator-approved backup/recovery point and backup
   restoration procedure before changing RDS. Back up each Fog SQLite database
   safely while stopped (or with SQLite's backup API), including WAL consistency,
   before allowing the automatic v2 upgrade. Record checksums and node ownership.
2. With DBA approval, apply **only** migration 010 using an authorized migration
   identity against the existing application database. Do not execute 009 or grant
   schema-change permissions to Fog. The ingestion runtime needs SELECT/INSERT on
   the two new tables, not DDL or access from nodes. Review the existing backend
   account's grants; this change does not alter them automatically.
3. Generate independent production node tokens offline. Deliver each token only to
   its corresponding node. Add the hashed registry array as `FOG_NODE_AUTH` to the
   existing backend Secrets Manager JSON while preserving DATABASE_URL/JWT_SECRET
   and existing values. Never publish the whole secret in terminal output. The
   prepared `start-backend.mjs` maps that array to the backend registry in memory
   only when ingestion is enabled; no new AWS IAM permissions are required for an
   existing launcher that already reads this secret.
4. Use the existing reviewed `deploy/ec2/deploy.py` workflow for an approved release.
   Its local packaging allowlist now also includes `fog/package.json` and the two
   shared contract files; omitting them would break the relative ESM imports.
   Keep ingestion disabled initially and validate existing health/login behavior.
   Enable `FOG_INGESTION_ENABLED=true` in the existing protected runtime environment
   through the approved operations path, then restart the backend using its
   existing service procedure. The prepared installer preserves this allowlisted
   toggle on subsequent releases. No token or registry belongs in runtime.env.
   Invalid/missing node registry prevents an enabled backend from starting.
5. Existing HTTPS Nginx `/api` proxying and its 2 MiB outer limit suffice; this route
   enforces 512 KiB internally. No Nginx edit is proposed. Verify the deployed
   proxy remains trusted only from loopback and cannot be bypassed externally;
   `req.secure` relies on correctly constrained forwarded headers. Use a publicly
   trusted hostname/IP certificate matching the configured URL.
6. Configure each node with its own IDs/catalog/volume, trusted HTTPS URL and a
   read-only 0600 token file. Use an approved network configuration with outbound
   access to the endpoint; do not use the offline `network_mode:none` Compose file
   for online deployment or deploy the disposable test stack. Set conservative
   batches/timeouts/retry thresholds and explicitly enable synchronization. No
   current EC2 address or API Gateway URL is embedded in the implementation.
7. Approved live smoke tests should use a dedicated synthetic node/scope and tiny
   batch: unauthenticated rejection, scoped acceptance, duplicate replay, content
   conflict, wrong branch/device, local outage/recovery and persisted receipt.
   Confirm central `simulated=1`, `processing_status=pending`, local originals
   retained, and no HR/payroll writes. Recheck existing app health and login.
   None of these live tests have been performed here.
8. Roll back behavior by disabling node synchronization and backend ingestion,
   then restoring the prior backend artifact if needed. Keep the additive inbox
   tables/data for investigation; do not drop records to roll back code. An old
   schema-v1 Fog binary cannot open the upgraded v2 database: prefer the v2 binary
   with sync disabled, or restore a consistent pre-upgrade backup into a separate
   reviewed recovery volume and reconcile newer events before changing traffic.

The proposed plan introduces no new recurring AWS service charge by design. Existing
EC2 CPU, RDS storage/I/O, backup size, deployment artifact storage and network usage
can increase with actual volume; no numeric price estimate or live credit/billing
check was performed. Keep batches small, retention explicit and costs under review.

## Future compatibility and known limits

Delivery is at-least-once with idempotent central effects, not exactly-once. Today a
durable ACK means inbox COMMIT, and final processing stays pending. In Stage 5 a
repository/transport implementation can acknowledge successful durable SQS enqueue
through the same versioned receipt, without claiming MySQL processing. The future
consumer must preserve event IDs, deduplicate writes, retain raw payload/local
results, distinguish failed/dead-letter outcomes and apply authoritative HR rules
once at the cloud business layer. SNS/EventBridge publication and DLQ handling are
future work. Gateway/Lambda deployment needs platform body/timeout limits reviewed.

The backend remains stateless with injected database access; it requires no new EC2
local persistent files or systemd dependency in application logic. ECS/Fargate/ALB
deployment changes hosting/configuration, not the Fog core. Existing deployment
scripts are only a current-environment operational adapter. No Stage 5/6 resources
have been implemented or provisioned.

Operational limits: no physical ZKTeco adapter, authoritative processing consumer,
receipt status query, dashboard, cloud roster synchronization, rate limiter, event
retention policy or automatic held-event remediation. TLS/per-node auth and batch
limits do not replace production capacity/abuse controls. Local SQLite is synchronous
and cannot protect against host/disk loss without backups. Central deduplication
records/aliases must be retained as long as old events may be replayed. Local results
are preserved from first acceptance and are not independently signed or reprocessed.
Only Linux ARM64 and the stated macOS runtime were executed; other architectures,
live reverse-proxy integration, AWS quotas and production load remain unverified.

## Change inventory

New files (22):

```text
backend/config/fog-nodes.example.json
backend/scripts/create_fog_node_key.js
backend/src/fog/ingestion-service.js
backend/src/fog/mysql-repository.js
backend/src/fog/node-auth.js
backend/src/fog/runtime.js
backend/src/routes/fogRoutes.js
backend/test/fog/ingestion.test.js
backend/test/fog/support/isolation.js
backend/test/fog/support/server.js
database/migrations/010_fog_ingestion.sql
fog/compose.sync-test.yaml
fog/docs/cloud-sync.md
fog/src/contracts/ingestion.js
fog/src/storage/migrations/002_delivery_control.sql
fog/src/sync/config.js
fog/src/sync/http-adapter.js
fog/src/sync/worker.js
fog/test/cloud/ingestion.Dockerfile
fog/test/cloud/ingestion.Dockerfile.dockerignore
fog/test/cloud/run-integration.mjs
fog/test/sync.test.js
```

Modified files (13):

```text
backend/src/app.js
backend/src/server.js
deploy/ec2/deploy.py
deploy/ec2/install-release.sh
deploy/ec2/start-backend.mjs
fog/.gitignore
fog/README.md
fog/package.json
fog/src/cli.js
fog/src/config.js
fog/src/storage/sqlite-store.js
fog/test/agent.test.js
fog/test/sqlite-store.test.js
```

No dependency/lockfile changes. Frontend, Terraform, migration 009, existing
attendance/payroll services, the legacy biometric agent and offline Compose file
are unchanged. Deployment script changes prepare shared-contract packaging,
in-memory node registry loading and toggle preservation; none was deployed.
