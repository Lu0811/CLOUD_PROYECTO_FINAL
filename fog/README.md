# Fog Computing — simulation and physical integration

Latest acceptance: [ADMS emulated end-to-end in AWS](../deploy/physical/ADMS_CLOUD_VALIDATION.json). Central
physical flags are enabled; the temporary node is stopped and its central token
revoked. Hardware interoperability remains pending. Older activation-off notes
below retain their historical/default scope.

Current deployment status: [consolidated Physical Fog evidence](../deploy/physical/README.md).
Lambda/IAM and ECS deployed; physical flags remain off. Real hardware and physical
ADMS-to-RDS acceptance are pending. Earlier stage notes below are historical.

Physical integration is deployed; physical activation remains disabled. See [Physical Fog Integration](docs/physical-integration.md) for its
contract, durable ACKs, authorization, activation gates and pending verification.

This independent package provides deterministic device simulation, preliminary local
processing, SQLite persistence, a transactional outbox and three isolated Docker
nodes. It needs no Internet, physical device, credentials, Express, MySQL, AWS SDK
or backend configuration for offline operation. It never loads environment files.
Stages 4.6–4.7 add optional authenticated HTTPS synchronization and a separate cloud
inbox, without authoritative attendance/payroll processing. See
[Cloud ingestion and synchronization](docs/cloud-sync.md) for the contract,
configuration, isolated tests, diagrams and unexecuted deployment plan.

Stage 4.3 was verified before Stage 4.4, which was verified before Stage 4.5.
The version 1 event contract and initial migration are preserved. SQLite schema v2
adds delivery control; the original 13 storage cases remain, with the expected
schema version updated.

The original `biometric-agent.js` is preserved unchanged. It remains a separate,
legacy MySQL-dependent entry point and is **not** used by this package or its tests.

## Device adapters and simulation — Stage 4.3

`DeviceAdapter` defines `read(options)` and `close()`. Adapters do not know about
cloud transport or labor rules. `SimulatedDevice` returns the existing
version 1 event envelope. The physical ZKTeco push adapter invokes an injected
durable receiver and acknowledges only after the SQLite transaction commits. A physical record with no reliable
entry/exit indication must report `unknown`, never infer alternating punches here.

The simulator uses only `worker-demo-*` identifiers and synthetic metadata. There
are no names, DNI, photos, fingerprints or biometric templates. Its configuration
includes node/branch/device identity, worker IDs, source timezone and start time.
Read options include `count` (0–1000 unique records), `startIndex`, `runId`,
`repeatEvery` and `scenario`. Repetitions add extra records to the read result:
`count=100, repeatEvery=10` yields 110 reads but only 100 unique source identities.

Records alternate **source-declared** entry and exit for each worker. Each cycle
advances one day, entry defaults to 08:00 and exit to 16:00. Alternate worker pairs
receive a reproducible 15-minute entry delay. Timestamps and late offset are
constructor configuration, not random values or the current clock.

`sourceId` hashes `(runId, scenario, index)`; `eventId` also includes node, branch
and device. Downloading the same records again yields the same IDs. Changing an
existing stream's time/worker configuration without changing `runId` can produce
explicit content conflicts; allocate a new run ID for a genuinely new scenario.
Distinct nodes/devices may reuse source sequence values because storage scopes them.

Scenarios: `valid`, `invalid-timestamp`, `unknown-worker`, `invalid-worker`,
`wrong-node`, `wrong-branch`, `wrong-device`, `ambiguous`, `incomplete`.
Invalid scenarios deliberately return bad source records for pipeline tests; their
UTC metadata does not make an invalid original timestamp acceptable.

## Preliminary processing — Stage 4.4

`LocalProcessor` receives an injected store and reference catalog. It validates
structure, strictly converts source wall time to UTC, rejects a supplied UTC value
that disagrees, verifies node/branch/device/timezone, checks the catalog and delegates
identity deduplication plus atomic persistence to the SQLite store.

`config/workers.example.json` contains five fictitious workers and configurable
synthetic daily reference schedules. The general catalog accepts unique opaque IDs;
the simulator restricts generated workers to `worker-demo-*`. No cloud roster or
real worker data is loaded.

| Input | Local policy |
|---|---|
| Valid known worker, entry | Preliminary `entry` plus `on_time`/`late` against the configured daily reference. |
| Valid known worker, exit | Preliminary `exit`; lateness is `not_applicable`. |
| Missing/unknown direction | Persist as `unknown`, `undetermined`, with `MISSING_DIRECTION`/`DIRECTION_UNKNOWN`. |
| Missing schedule | Preserve entry; attendance remains `undetermined` with `SCHEDULE_UNAVAILABLE`. |
| Unknown/invalid worker | Reject with `UNKNOWN_WORKER`/`INVALID_WORKER`; no event or outbox insert. |
| Invalid timestamp, scope, structure or conflicting identity | Reject with an explicit code; no valid outbox entry. |
| Identical ID/source replay | Return `duplicate`; preserve the first event and local result. |
| Storage/I/O failure | Abort visibly as an operational failure; never silently classify it as invalid input. |

Rejections are represented by reason counters in structured batch logs and return
values; raw rejected payloads are **not persisted**. Operators must retain logs if
needed. This is an explicit rejection policy, not a durable quarantine implementation.

Every stored classification has `preliminary: true`, processor/catalog versions,
and `pairing: not_evaluated`. The pipeline does not pair shifts, determine whether
an exit has an entry, close attendance, enforce paid periods, calculate salary or
confirm payments. It does not copy backend attendance/payroll services. A source-
declared exit alone is retained, without claiming a complete shift.

Schedules here are synthetic **daily wall-time references**, not full calendars,
effective-dated HR schedules, overnight shift allocation or authoritative lateness
rules. Tolerance is catalog configuration; changing it is not a payroll policy change.
Unknown direction or missing context produces an explicit undetermined result.

Source time is preserved as `occurredAt`; `occurredAtUtc` uses canonical UTC
milliseconds. The adapter/pipeline supports modern years 2000–2099 in `America/Lima`
and `UTC`. Lima uses UTC−05:00 with an Intl round-trip check against runtime timezone
data. Invalid calendar dates and implicit host timezone parsing are rejected. Other
zones require an explicit future adapter extension, not a guessed offset.

## Agent and CLI

`FogAgent` orchestrates adapter -> processor -> store/outbox using dependency
injection. Only `config.js` reads explicitly named `FOG_*` environment keys. There
is no dotenv or backend environment load. Optional synchronization uses its own
explicit endpoint and credential provider; it is disabled by default.

| Environment key | Meaning |
|---|---|
| `FOG_NODE_ID`, `FOG_BRANCH_ID`, `FOG_DEVICE_ID` | Required independent identities. |
| `FOG_DB_PATH` | Required SQLite path. |
| `FOG_DEVICE_TYPE` | Optional; only `simulated` is enabled. |
| `FOG_TIMEZONE` | Default `America/Lima`. |
| `FOG_CATALOG_PATH` | Optional own JSON catalog; defaults to the packaged synthetic example. |
| `FOG_SIM_START_AT` | Default `2026-12-07 08:00:00`; fictitious reproducible source time. |
| `FOG_BATCH_SIZE` | Default 100, maximum 1000. |
| `FOG_RUN_ID` | Default `demo-v1`, stable simulation stream identity. |
| `FOG_POLL_INTERVAL_MS` | Default 30000; minimum 100. |

From the repository root, for local one-shot use:

```bash
export FOG_NODE_ID=fog-arequipa FOG_BRANCH_ID=arequipa FOG_DEVICE_ID=sim-arequipa
export FOG_DB_PATH="$PWD/fog/data/arequipa.sqlite"
node fog/src/cli.js once --count 100 --run-id demo-v1
node fog/src/cli.js generate --count 100 --run-id demo-v1 --repeat-every 10
node fog/src/cli.js generate --count 3 --scenario invalid-timestamp
node fog/src/cli.js status
```

`once` and `generate` are equivalent. `status` prints durable storage counters and
actual SQLite settings; `health` also fails if the database has not initialized.
`serve` initializes and stays idle for explicit CLI generation. `poll --count 100`
repeatedly reads the same fixed device history, modelling repeated device downloads;
it does not fabricate an ever-growing stream. Use another run ID/range for new data.
Both long-running modes handle SIGINT/SIGTERM, stop work and close the database.

JSON logs report node identity and aggregate `batch_completed`, `ready`, `shutdown`
or `agent_failed` records. Batch counters distinguish received, stored, duplicates,
rejected, ambiguous, entry/exit and on-time/late. They are **per batch**, not a durable
lifetime error ledger. Storage counters are durable totals; they survive restart.
No raw event payloads, personal fields, credentials or environment dumps are logged.

## Multi-node Docker deployment — Stage 4.5

All services use one reusable image, pinned to the previously verified Node 24.23.0
multi-platform base. The Docker context has an explicit allowlist: only package
metadata, `src/` and the synthetic example catalog enter the image. The legacy agent,
tests, databases, `.env` files and backend are excluded. There is no npm install.

| Service | Node / branch | Device | Named volume |
|---|---|---|---|
| `arequipa` | `fog-arequipa` / `arequipa` | `sim-arequipa` | `arequipa-data` |
| `lima` | `fog-lima` / `lima` | `sim-lima` | `lima-data` |
| `cusco` | `fog-cusco` / `cusco` | `sim-cusco` | `cusco-data` |

Compose scopes volumes by project. Each node uses `/data/events.sqlite` in its own
volume. The packaged catalog is shared read-only; identity/configuration and mutable
state are independent. These are logical branches on **one MacBook**, not physically
distributed deployments or protection from failure of that machine.

Containers use user `node`, a read-only root filesystem, dropped capabilities,
`no-new-privileges`, resource limits, SIGTERM handling and a SQLite health check.
There are no published ports or privileged services. `network_mode: none` provides
real offline isolation, not an application flag. The agent does not need Internet.
The separate `compose.sync-test.yaml` provides isolated HTTPS connectivity for
Stage 4.7 testing; the standard offline Compose file remains unchanged.

Run from the repository root; `--env-file /dev/null` avoids implicit project env files:

```bash
# Build once; all three services reference the same image.
docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml build arequipa
docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml up -d --no-build --wait

# Generate 100 unique events on each node, then repeat to verify deduplication.
for node in arequipa lima cusco; do
  docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml exec -T "$node" \
    node src/cli.js generate --count 100 --run-id demo-v1
done

docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml exec -T lima node src/cli.js status
docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml logs --tail 20
docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml restart
docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml up -d --no-build --force-recreate --wait
docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml stop arequipa
docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml start arequipa
# Stop/remove containers while retaining all node volumes:
docker compose --env-file /dev/null -p hr-fog-dev -f fog/compose.yaml down
```

Do not use `down --volumes` for development data you want to retain. No existing user
volumes are deleted by the implementation. ARM64 is verified end-to-end. The base
manifest also includes AMD64; this execution does not claim an AMD64 runtime test.
There are no new native npm dependencies or architecture-specific application files.

## Verification — Stages 4.3–4.5

```bash
npm --prefix fog run test:simulator
npm --prefix fog run test:processing
npm --prefix fog test
npm --prefix fog run test:compose
```

The local suite has 36 tests: the original 28 simulator, processor, agent and
storage cases plus 8 synchronization cases. The storage version expectation and
agent synchronization status now reflect schema v2 and disabled synchronization.
See the cloud-sync guide for current verification results. The original baseline
passed on macOS Node 26.12.1 and Linux ARM64 Node 24.23.0 with networking disabled. CLI tests include an empty AWS/MySQL
configuration, deterministic replay, persisted status and graceful polling shutdown.

`test:compose` explicitly builds and starts three nodes in a unique `hr-fog-test-*`
project, image tag and new disposable volumes. It asserts initial emptiness, one
image, independent volumes, user/rootfs/network configuration and:

1. 100 events + 100 pending outbox entries per node: 300 total.
2. Replays leave those counts unchanged.
3. 54 invalid/wrong-scope events leave no additional outbox entries.
4. Restart and force-recreation preserve all 300 events.
5. Lima and Cusco each store a new event with Arequipa stopped (final test total 302).
6. All three containers have network namespace `none`; actual external TCP probes
   fail while the local pipeline works.

The harness removes **only its own labelled disposable project volumes/containers**
in a finally block. It never targets the default/development project, uses no `prune`
command and leaves unrelated volumes untouched. Docker must be available. No cloud,
backend integration test or physical device is contacted. The test image tag/build
cache may remain locally for inspection.

## Runtime and dependencies

- No npm dependencies and no installation step are required.
- Verified locally: Node.js **26.12.1** / SQLite **3.54.1** on macOS.
- Verified in Docker: Node.js **24.23.0** / SQLite **3.54.1**, Linux ARM64.
- Verified official image tag: `node:24.23.0-bookworm-slim`, with Linux ARM64 and
  AMD64 manifests. The tests used the immutable index reference:

  `node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f`

`node:sqlite` is built into the selected runtime, with no experimental flag.
Node 24.23.0 labels it Stability 1.2 (release candidate); this is not a claim of
stable API status. `DatabaseSync` is synchronous: keep transactions/batches short.
A small storage wrapper confines future API changes to this component.
Backend/frontend engines and dependencies are unchanged.

References: [Node 24 SQLite](https://nodejs.org/download/release/v24.23.0/docs/api/sqlite.html),
[SQLite WAL](https://sqlite.org/wal.html),
[SQLite synchronous](https://sqlite.org/pragma.html#pragma_synchronous).

## Version 1 event contract

`src/contracts/event.js` defines and validates this cloud-neutral envelope:

```js
const event = {
  contractVersion: 1,
  eventId: 'event-demo-001',
  nodeId: 'node-demo-arequipa',
  branchId: 'branch-demo-arequipa',
  deviceId: 'device-demo-a',
  workerId: 'worker-demo-a',
  sourceId: 'device-record-demo-001',
  occurredAt: '2026-12-06 09:00:00',
  sourceTimezone: 'America/Lima',
  occurredAtUtc: '2026-12-06T14:00:00.000Z',
  payload: { simulated: true, sequence: 1 }
}
```

IDs are opaque strings, not numeric database keys or real DNI values. The future
adapter must allocate `eventId` once and retain it. `sourceId` must remain stable
across repeated downloads from the same device: prefer its native record ID or a
carefully defined source fingerprint. Neither a download timestamp nor a newly
allocated UUID per poll is a sufficient source identity. Record counters that reset
must include a stable device generation identifier.

`occurredAt` preserves the original source timestamp as text; `occurredAtUtc` is
normalized by the future adapter. Storage validates canonical UTC format and the
timezone name but does not infer/convert the device timestamp or compare the two.
All UTC instants use `YYYY-MM-DDTHH:mm:ss.sssZ`. Unknown envelope versions or fields
are rejected instead of silently discarded. Payloads are JSON objects; nested JSON
values are preserved. Undefined, non-finite numbers, Dates and cycles are rejected.

Canonical JSON sorts object keys while retaining array order and JSON values.
The original structured payload is preserved, not the original wire bytes,
whitespace or key order. There is no biometric-specific transformation.

## Local schema and durability

Schema version is tracked through `PRAGMA user_version`; the current version is 2.
Initialization runs `storage/migrations/001_initial.sql` and then additive
`002_delivery_control.sql` transactionally; existing v1 files upgrade on open.
Unknown future schema versions fail closed rather than being downgraded.

| Table | Responsibility |
|---|---|
| `store_identity` | Binds one database file to one node/branch; reopening with another identity fails. |
| `events` | Immutable event envelope, original JSON payload, SHA-256 payload/content hashes, optional preliminary local result, local creation time. |
| `outbox` | One FK-linked entry per event: status, attempts, retry time, sanitized last error, creation time, local acknowledgment time and durable receipt. |
| `outbox_delivery` | Active/blocked/rejected state, persistent retry count, fenced lease owner/expiry and last operational code. |

Constraints/indexes:

- `events.event_id` is the primary key.
- `(node_id, device_id, source_id)` is unique for repeated device downloads.
- `outbox.event_id` is both primary key and FK to `events`, with deletion restricted.
- CHECK constraints validate JSON, statuses, counters and acknowledgment consistency.
- Indexes support event time and due outbox retrieval.
- Foreign keys are enabled and checked on every connection; tests verify enforcement.
- `journal_mode=WAL`, `synchronous=FULL`, `busy_timeout=5000`, `trusted_schema=OFF`.
- Database permissions are 0600; newly created parent directories are 0700. Tests
  verify private DB/WAL/SHM modes on macOS and Linux.

WAL and FULL prioritize committed-record durability over maximum throughput; actual
power-loss guarantees depend on the filesystem/storage honoring flush operations.
Use a separate local Docker named volume per node, containing the DB and WAL/SHM
files together. Do not share one database between nodes or put WAL on a network
filesystem. An active WAL database must not be backed up by copying only its main
file. No backup, retention, encryption-at-rest or recovery service is implemented.

SQLite files and sidecars are narrowly ignored within `fog/`; `fog/data/` is reserved
for local data. Database paths remain caller-configurable; choose `.sqlite` paths
inside that directory for manual work, and never commit arbitrary data files.

## Storage API

```js
import { SqliteStore } from './src/storage/sqlite-store.js'

const store = new SqliteStore({
  path: './fog/data/arequipa.sqlite',
  nodeId: 'node-demo-arequipa',
  branchId: 'branch-demo-arequipa'
})
try {
  store.persistEvent(event, {
    localResult: { processorVersion: 1, provisional: true, state: 'unclassified' }
  })
  const pending = store.getPending({ limit: 100 })
  // The optional sync worker consumes these records; this read makes no request.
  console.log(store.getCounters())
} finally {
  store.close()
}
```

| Method | Contract |
|---|---|
| Constructor | Creates/opens a file, initializes schema and validates node/branch ownership. Optional `clock` returns canonical UTC, primarily for deterministic tests. |
| `persistEvent(event, { localResult })` | Atomically inserts event + outbox. Returns `{ inserted, deduplicatedBy, event }`. |
| `getEvent(eventId)` | Returns envelope, hashes, first local result and creation time; null when absent. |
| `getOutbox(eventId)` | Returns synchronization metadata and durable receipt; null when absent. |
| `getPending({ now, limit })` | Returns due `{ event, outbox }` records in deterministic order; default 100, maximum 1000. Does not claim a lease or change state. |
| `recordFailure(eventId, { error, nextRetryAt })` | Records a sanitized error category, increments attempts and sets `retry`. The caller chooses backoff; no scheduling loop exists. |
| `acknowledge(eventId, receipt)` | Records a validated durable receipt; keeps the original event and local result. Repeating acknowledgment is a no-op. |
| `getCounters({ now })` | Snapshot counts: events, outbox, pending (including retries), retrying, accepted and due. |
| `getSettings()` | Reports actual schema/durability/FK settings. |
| `close()` | Closes safely; repeated close is allowed. Other operations after close fail clearly. |

Identifiers/content conflicts throw `StorageConflictError` with explicit codes,
including `EVENT_ID_CONFLICT`, `SOURCE_ID_CONFLICT`, `EVENT_SCOPE_CONFLICT` and
`STORE_IDENTITY_CONFLICT`. Missing events and attempts to retry accepted events
also have explicit codes. SQL failures propagate after transaction rollback.
Do not log raw SQL exceptions with event parameters; this module logs nothing.

## Transactional outbox and idempotency

`BEGIN IMMEDIATE` encloses both inserts; commit occurs only after the outbox insert
succeeds. Any failure rolls back both. The tests inject an actual SQLite trigger
failure on the second insert, then verify both tables remain empty and a subsequent
retry succeeds. Deduplication checks and writes use the same write transaction.

- Same event ID + identical immutable content: return the existing event.
- Same event ID + different immutable content: explicit conflict.
- Same node/device/source + a new event ID and identical content: return the
  original canonical event ID, without allocating a second outbox entry.
- Same source identity + different content: explicit source conflict.
- Another device may reuse the same source sequence without collision.
- `payloadHash` hashes canonical payload JSON. `contentHash` also covers version,
  node/branch/device/worker/source identities and both timestamps/timezone, excluding
  the allocated event ID, creation time and preliminary result.

The optional local result is separate from immutable source content. The first
saved result is retained; repeated ingestion neither replaces it nor runs business
rules. Updating/reprocessing results is not part of this minimal interface.
Hashes are unkeyed deduplication/integrity checksums, not signatures or protection
against someone who can rewrite the database. Reads do not perform a full integrity
scan or authenticate the hashes.

Outbox states: `pending` -> `retry` -> `accepted`, or `pending` -> `accepted`.
`attemptCount` counts each recorded failure plus the first successful acceptance;
it does not count an in-flight attempt that crashes before being recorded. Accepted
records cannot be returned to retry; duplicate ingestion never requeues them.

A version 1 acknowledgment has this form:

```js
store.acknowledge('event-demo-001', {
  contractVersion: 1,
  eventId: 'event-demo-001',
  nodeId: 'node-demo-arequipa',
  acceptance: 'durable',
  receiptId: 'receipt-demo-001',
  acceptedAt: '2026-12-06T15:00:00.000Z'
})
```

`acceptedAt` comes from the ingestion receiver; `acknowledgedAt` is local receipt time.
**Accepted means durable cloud acceptance only, never final attendance/payroll
processing.** It could later mean an ingestion transaction or a durable queue write,
according to the versioned receiver contract. Stage 4.2 tests use synthetic receipts;
Stage 4.7 integration uses committed disposable MySQL records. No live AWS acceptance
has been tested.

The delivery model is at-least-once with idempotent effects. Loss of an ACK leaves
the event eligible for retransmission. Stage 4.7 adds retries, authenticated
transport and fenced batch claims; it does not claim exactly-once delivery.

## Isolation and tests

All fixtures use `worker-demo-*` identifiers and synthetic payloads. Do not put real
DNI, templates, photos, credentials or unnecessary personal data into the payload.
The store cannot determine whether caller-provided JSON contains sensitive data;
that responsibility belongs to future input adapters and configuration.

From the repository root:

```bash
npm --prefix fog test
```

Container verification (mounts **only fog**, read-only; temporary DBs are in tmpfs):

```bash
docker run --rm --network none --read-only \
  --tmpfs /tmp:rw,nosuid,nodev,size=64m \
  --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges \
  --mount "type=bind,source=$PWD/fog,target=/work,readonly" --workdir /work \
  node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f \
  node --test test/sqlite-store.test.js
```

Stage 4.2 baseline: **13 storage tests pass locally and 13 pass in Linux ARM64**;
these same cases are preserved in the current 36-test suite. They cover
100 events and 100 outbox records, reinsertion, ID/source conflicts, canonical JSON,
reopen persistence, 25 acknowledgments leaving 75 pending, retry persistence, actual
transaction rollback, independent files, schema/settings/FK/permissions, invalid
inputs, closed-store behavior and a subprocess with an empty environment and a
restricted set of built-in imports. The container suite has networking disabled.
An initial local run had one false positive in a static test guard matching a
comment; that guard was removed and both complete suites then passed.

The unit and offline suites invoke no backend integration tests or MySQL connection.
The explicit `test:cloud` command runs only the new guarded ingestion suite against
a disposable MySQL database. No administrative credential file, backend environment,
AWS credential or production database is loaded by these tests.

## Next stages and future architecture boundary

Stages 4.6 and 4.7 now provide the optional HTTPS adapter, durable central inbox,
per-node authentication and fenced synchronization worker. See
[the detailed guide](docs/cloud-sync.md) for acceptance evidence and limitations.
The endpoint is configurable; no current EC2 address is hardcoded in Fog.

The core imports neither Express nor AWS clients. API Gateway/Lambda can replace
Express and acknowledge durable SQS acceptance through the same version 1 receipt;
authoritative processing remains separate and must be idempotent. Moving the web
application to ECR/ECS/Fargate behind an ALB does not change the Fog core.
No Stage 5/6 resources, dashboard, physical-device adapter or Stage 4.8 were implemented.

## Monitoring — Stage 4.8

The existing administrator UI now includes Monitoreo Fog. See
[monitoring architecture, contracts and demonstration](docs/monitoring.md).

Deployment review and isolated manual UI commands: [deployment readiness](docs/deployment-readiness.md).
