# Fog local persistence — Stage 4.2

This package provides isolated SQLite event persistence and a transactional outbox.
It requires no network, device, credentials, Express, MySQL, AWS SDK or backend
configuration. It never loads environment files. No attendance or payroll rules,
HTTP client, simulator, Compose deployment or cloud endpoint are implemented here.

The original `biometric-agent.js` is preserved unchanged. It remains a separate,
legacy MySQL-dependent entry point and is **not** used by this package or its tests.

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

Schema version is tracked through `PRAGMA user_version`; only version 1 is currently
supported. Initialization runs `storage/migrations/001_initial.sql` transactionally.
Unknown future schema versions fail closed rather than being downgraded.

| Table | Responsibility |
|---|---|
| `store_identity` | Binds one database file to one node/branch; reopening with another identity fails. |
| `events` | Immutable event envelope, original JSON payload, SHA-256 payload/content hashes, optional preliminary local result, local creation time. |
| `outbox` | One FK-linked entry per event: status, attempts, retry time, sanitized last error, creation time, local acknowledgment time and durable receipt. |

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
  // A future transport consumes these records; no request is made here.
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

`acceptedAt` comes from the future receiver; `acknowledgedAt` is local receipt time.
**Accepted means durable cloud acceptance only, never final attendance/payroll
processing.** It could later mean an ingestion transaction or a durable queue write,
according to the versioned receiver contract. Tests use synthetic receipts; no cloud
acceptance has occurred during Stage 4.2.

The intended future model is at-least-once delivery with idempotent effects. Loss of
an ACK leaves the event eligible for retransmission. This store does not implement
exactly-once delivery, transport retries, request authentication or batch claiming.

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

Verified results: **13 tests pass locally and 13 pass in Linux ARM64**. They cover
100 events and 100 outbox records, reinsertion, ID/source conflicts, canonical JSON,
reopen persistence, 25 acknowledgments leaving 75 pending, retry persistence, actual
transaction rollback, independent files, schema/settings/FK/permissions, invalid
inputs, closed-store behavior and a subprocess with an empty environment and a
restricted set of built-in imports. The container suite has networking disabled.
An initial local run had one false positive in a static test guard matching a
comment; that guard was removed and both complete suites then passed.

No existing backend integration tests are invoked. No administrative credential
file, backend environment, AWS credential or MySQL connection is used.

## Next stages and future architecture boundary

This stage only implements contracts and storage. Processing, device adapters and
transport remain separate future components. The next increment should exercise
this store with a deterministic synthetic device adapter, without connecting AWS.

A future HTTP adapter should receive configuration such as `sync.endpoint`,
`sync.requestTimeoutMs`, `sync.batchSize` and a credential provider. It should expose
an operation such as `sendBatch(events)` that returns durable receipts. It maps
stored rows to the versioned event envelope; local timestamps/hashes/results remain
separate metadata and must not be silently treated as authoritative business data.
There is no default endpoint or current EC2 URL in the Fog package.

The core should know neither Express nor AWS service clients. Moving ingestion to
API Gateway/Lambda with SQS/SNS/EventBridge changes the transport configuration and
cloud implementation, not SQLite or device processing. A receiver must return
`acceptance: 'durable'` only after durable storage/queue acceptance, with final
processing reported separately. Moving the web/backend deployment to ECR/ECS/Fargate
behind an ALB similarly leaves the Fog core unchanged. No Stage 5/6 resource or
HTTP adapter is implemented/provisioned here.
