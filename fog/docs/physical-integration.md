# Physical Fog Integration

Validated locally with HTTP AdmsDevice emulation and disposable MySQL: 53 focused
cases passed, frontend compiled once, Lambda ZIPs generated/inspected and Terraform
validated. One final plan proposes seven in-place updates with physical flags off.
See [validation evidence](../../deploy/physical/VALIDATION_RESULTS.json) for exact
scope, artifact hashes and the protected saved plan path. **No hardware validation,
cloud pipeline write, deployment or physical activation was performed.** Baseline
Stage 1–6 evidence retains its original scope. Keep physical cloud switches false.

## One pipeline, two device profiles

ZKTeco ADMS / SimulatedDevice → local Fog → SQLite + transactional outbox → HTTPS
API Gateway → ingestion Lambda → existing SQS → existing consumer Lambda → RDS.
No additional tables, queues, Lambdas or dependencies. No SNS changes. The legacy
`fog/biometric-agent.js` and `marcaciones_biometrico` are not part of this path.

Synthetic devices retain `synthetic-cloud-v1`. Physical devices use
`physical-receipt-v1`: a technical receipt, with `scope: physical_punch_receipt`,
`attendance/pairing: not_evaluated`, `workerResolution: pending_review` and unknown
direction. Every physical user initially requires review: no authoritative HR
lookup or mapping is claimed. There is no review/edit workflow in this phase.
Authorized reviewers can recover the original device user from the existing event
JSON; future mapping must not edit that event or its hashes. No shifts, tardiness,
tareo or payroll are calculated. Existing backend labor services remain unchanged.

## Contract and identity

`contractVersion: 1`, event/source IDs, canonical hashes and source-key uniqueness
are retained. Physical payload profile `adms-attlog-v1` allows only:
`profile`, `source`, `simulated`, `direction`, `deviceSn`, `rawEmployeeId`,
`deviceStatus`, `verifyType`, `workCode`, `reserved` (up to two numeric fields).
Physical preliminary results also have a strict allowlist. Photos, user enrollment,
fingerprint/face templates and arbitrary extra fields are rejected, not persisted.
Only `table=ATTLOG` is accepted. Unknown PINs are not malformed records.

The supported wire line is:

```
PIN<TAB>YYYY-MM-DD HH:mm:ss<TAB>status<TAB>verify<TAB>workCode[<TAB>reserved1[<TAB>reserved2]]
```

PIN: 1–64 ASCII letters/digits/underscore/dot/hyphen, preserved as text (including
leading zeros). Numeric codes: 0–65535. Worker reference: `device-user:<PIN>`;
it is not a `trabajadores.id` or an implicit DNI association. Original local time,
IANA timezone and canonical UTC remain together. Timestamp consistency is checked
locally, at ingestion and in the consumer's authorized device validation.

This wire profile exposes no native record ID. Source identity is SHA-256 over
`[profile, SN, PIN, originalWallTime, status, workCode]`. Event identity additionally
includes configured node/branch/device, as before. Verification/reserved metadata
is content: changing it for that source raises a conflict. Status/work code distinguish
simultaneous records. Retries never introduce receipt-time/random IDs. Exactly
identical same-second records cannot be distinguished without a native identifier;
do not claim otherwise or allocate random identities. Validate this fallback and
possible native identifiers against the actual firmware before activation.

## Device policy and trust

The existing per-node registry retains `deviceIds` and `tokenHashes`; optional
`devicePolicies` must cover every listed device exactly once:

```json
{
  "deviceId": "zkteco-sp-01",
  "origin": "physical",
  "serialNumber": "REPLACE_WITH_REAL_SN",
  "timezone": "America/Sao_Paulo"
}
```

For compatibility, legacy entries without `devicePolicies` authorize **only
simulated** devices in `America/Lima`. Other synthetic timezones require explicit
policies. No physical policy is inferred from the client's `simulated` flag.
Node/branch/device/origin/SN/timezone must match. Keep policies for retired devices
needed for replay, and never reuse device IDs with another origin/clock. Token
rotation retains the existing two-hash mechanism; registry scopes must be unique.

Ingestion's existing `fog_auth` secret shape remains `{"FOG_NODE_AUTH":[...]}`.
Consumer/reconciliation read that same registry with a 60-second cache (ingestion:
30 seconds). Expired-cache refresh failure fails closed. SQS is a trusted IAM
producer boundary; no token is forwarded in a message, and the consumer checks its
expected queue ARN. Payload hashes provide integrity comparison, not authentication.
Registry changes/revocation must allow for cache delays and queued offline events.

The backend's separate existing `FOG_INGESTION_NODE_AUTH_JSON` registry must include
the physical entry for heartbeat/monitoring. Preserve all synthetic entries in both
registries. The example JSON contains placeholders, never usable credentials.

ADMS additionally requires an exact SN and a source-IP allowlist. It does not trust
forwarded IP headers. SN/IP controls are not cryptographic device authentication.
Restrict the host firewall/VLAN to the clock; verify Docker's observed source IP
without broadly allowing the network. LAN HTTP is not end-to-end encrypted.

## Durable receipt and recovery

The physical adapter invokes an injected receiver rather than buffering confirmed
punches. A complete valid request is one SQLite transaction: all events, outbox rows
and delivery controls commit or all roll back. Existing WAL + synchronous FULL,
unique keys, scope checks and durable volume are reused. This assumes storage honors
fsync; it does not survive loss of the host/volume without backups.

ACKs have distinct meanings:

1. ADMS `OK: N`: all N attendance lines committed locally or already existed
   identically. N is not the insert count. Parsing errors return 400, unauthorized
   clocks 403, content conflicts 409 and storage failures 503, without success ACK.
2. Fog queue-stage receipt: SQS confirmed publication, not RDS persistence.
3. Consumer success: event, aliases, technical result and state committed in RDS.
   A physical `processed` event still has no labor calculation.

If commit succeeds but the ACK is lost, replay is a duplicate. Outbox rows/leases
survive restart. Physical transient sync errors retry indefinitely with capped
backoff; synthetic retry limits are unchanged. Authentication/configuration errors
are held, never silently discarded. Inspect `held` and use `resume --event-id ID`
only after correcting the cause. No accepted event is deleted for retry.

The existing reconciliation processes its full bounded synthetic quota first, then
a separate physical quota when enabled (at most twice the configured per-origin
limit, also bounded by invocation time). Only `pending` events are eligible.
Unknown worker review does not keep transport pending and does not send a successful
physical receipt to DLQ. Conflicts/technical failures retain existing partial-failure
and DLQ archival behavior. Historical failed/dead-letter results are not automatically
redriven or overwritten; any future recovery requires explicit review.

The dashboard separates synthetic results, physical receipts, technical pending/
failed states and pending review. It shows no PINs or raw events. Logs contain counts,
transport IDs and sanitized categories, never tokens, SN/PIN or source payloads.

## Local physical configuration (future authorized operation)

Use `compose.physical.yaml` as its **own** Docker project. Do not merge it into the
deployed simulator Compose files and do not remove simulator volumes. The physical
volume is `hr-fog-physical_sao-paulo-data`. No worker catalog is required.

Set these outside Git before future startup:

- `FOG_ADMS_BIND_IP`: the host's specific LAN interface, never `0.0.0.0`.
- `FOG_ADMS_SERIAL`: exact clock SN.
- `FOG_ADMS_ALLOWED_IPS`: comma-separated exact source IPs visible to the container.
- Optional `FOG_ADMS_PORT`: host port, default 8080; container port stays 8080.
- `FOG_SYNC_ENABLED=false` and `FOG_PHYSICAL_SYNC_ENABLED=false` initially.

Receiver limits: 256 KiB per request, 1000 records, 1024 bytes per line, four active
uploads, bounded headers and 15-second request/socket timeouts. It requests only
AttLog, exposes no enrollment/command administration and does not infer direction.
The current Compose healthcheck checks SQLite; it does not prove hardware contact.

After separate consumer validation and activation approval, use `FOG_SYNC_URL`
(existing Terraform `fog_ingestion_url`, path `/api/fog/v1/events/batch`),
`FOG_TELEMETRY_URL` (existing CloudFront `/api/fog/v1/heartbeat`), and mount a
protected token read-only at `/run/secrets/node.token` via a private Compose
override. `FOG_SYNC_TOKEN_FILE` already points there. Set both local enable switches
true only at that point. No token mount or cloud activation is supplied by default.

The existing `backend/scripts/create_fog_node_key.js` can provision a token to a
protected directory during the future configuration phase. Its generated registry
is synthetic-compatible by default: explicitly add the physical policy before
registering that node. Never print/copy the token into Git or logs. Existing physical
SQLite events created by the old demo-ID adapter need a separate migration/review;
this change does not rewrite immutable records to a new identity profile.

## Validation and release commands

The focused validation recorded above is complete. The commands below are the
reference commands for later targeted rechecks; do not rerun unchanged scopes:

```sh
node --test fog/test/physical-device.test.js fog/test/simulated-device.test.js fog/test/local-processor.test.js fog/test/agent.test.js fog/test/sqlite-store.test.js fog/test/sync.test.js
node --test serverless/ingestion/test/handler.test.js serverless/ingestion/test/physical.test.js
node --test serverless/consumer/test/physical.test.js
node serverless/consumer/test/run-local.mjs serverless/consumer/test/physical-integration.test.js
node serverless/consumer/test/run-local.mjs serverless/consumer/test/consumer.test.js
node serverless/consumer/test/run-local.mjs serverless/consumer/test/automation.test.js
```

The MySQL runners use disposable, guarded local Docker databases only. Later add
actual clock/ACK/reboot tests, mixed-node offline recovery, restart/power-loss cases,
ambiguous/nonexistent DST times and the full Stage 1–6 regression acceptance.

The packagers, frontend build and Terraform validation/plan were executed during
preparation as recorded in the evidence. The following are reference commands for
a later changed candidate, not instructions to repeat the completed work:

```sh
node serverless/scripts/package.mjs
node serverless/scripts/package-consumer.mjs
terraform -chdir=infrastructure/terraform fmt -check
terraform -chdir=infrastructure/terraform validate
terraform -chdir=infrastructure/terraform plan -out=/private/tmp/physical-fog.tfplan
```

Packaging preserves the allowlist and updates the existing `ingestion.zip` /
`consumer.zip`. Existing Terraform `filebase64sha256` expressions track those files;
no prebuilt artifact or invented digest is committed. Consumer/automation share the
consumer ZIP, so its deployment plan also updates those existing functions.
Backend/frontend monitoring changes require their normal container release path.

Terraform adds no resources: it extends existing IAM/endpoint access only for
consumer and reconciliation to read `fog_auth`, and supplies queue ARN/feature
switches. There are no SQL migrations or business-table grants. Keep
`fog_physical_processing_enabled=false` and `fog_physical_ingestion_enabled=false`
until future validation. Activation order: deploy software/policies with ingress off;
validate consumer physically scoped fixtures with processing enabled; then enable
physical ingestion; finally enable the local node sync. Terraform rejects ingress
activation without enabled processing, consumer mapping and general ingestion.
Append `fog-sao-paulo` to the preserved `fog_monitored_node_ids` list and update the
backend registry when activating. This dependency check cannot prove real validation.
Review/apply only a fresh authorized plan, never a historical plan; no apply was run.
For the next authorized Lambda/IAM deployment, verify that the recorded artifact
hashes and saved plan still match the reviewed candidate, then use:

```sh
terraform -chdir=infrastructure/terraform apply /private/tmp/hr-physical-validation/physical-fog.tfplan
```

This command has NOT been executed. Keep physical flags off. If source/artifacts,
configuration or infrastructure changed, regenerate a plan under the next deployment
authorization instead of applying this saved one. Backend/frontend monitoring also
requires the normal Stage 6 image release; this saved plan keeps existing image
digests and does not publish those changes.

## Firmware assumptions still unverified

Field order (status before verification), five mandatory/up to two reserved numeric
columns, allowed PIN alphabet, decimal code limits, exact `OK: N` behavior, table
parameter, `Stamp=0` replay behavior, request timeouts, source IP through Docker,
and persistence/retry behavior on the physical clock all require actual captures.
Ambiguous local DST times have no offset discriminator in this profile; do not
activate a deployment spanning ambiguous times without an agreed policy. No claim
of hardware interoperability or end-to-end cloud validation is made here.

## Change inventory and suggested commit grouping

### Contrato, autorización y Fog local

- `fog/src/contracts/device-policy.js` (created).
- `fog/src/contracts/physical.js` (created).
- `fog/src/processing/physical-receiver.js` (created).
- `fog/src/adapters/adms-device.js` (modified).
- `fog/src/adapters/device-adapter.js` (modified).
- `fog/src/cli.js` (modified).
- `fog/src/config.js` (modified).
- `fog/src/contracts/ingestion.js` (modified).
- `fog/src/processing/local-processor.js` (modified).
- `fog/src/storage/sqlite-store.js` (modified).
- `fog/src/sync/config.js` (modified).
- `fog/src/sync/worker.js` (modified).

### Backend y monitoreo

- `backend/src/fog/ingestion-service.js` (modified).
- `backend/src/fog/monitoring.js` (modified).
- `backend/src/fog/mysql-repository.js` (modified).
- `backend/src/fog/node-auth.js` (modified).
- `components/FogMonitoringView.tsx` (modified).

### Serverless y empaquetado

- `serverless/consumer/src/automation-index.js` (modified).
- `serverless/consumer/src/automation.js` (modified).
- `serverless/consumer/src/database.js` (modified).
- `serverless/consumer/src/handler.js` (modified).
- `serverless/consumer/src/index.js` (modified).
- `serverless/consumer/src/processing.js` (modified).
- `serverless/ingestion/src/handler.js` (modified).
- `serverless/ingestion/src/index.js` (modified).
- `serverless/scripts/package-consumer.mjs` (modified).
- `serverless/scripts/package.mjs` (modified).

### Terraform y configuración

- `backend/config/fog-nodes.example.json` (modified).
- `fog/compose.physical.yaml` (modified).
- `infrastructure/terraform/automation.tf` (modified).
- `infrastructure/terraform/consumer.tf` (modified).
- `infrastructure/terraform/serverless-variables.tf` (modified).
- `infrastructure/terraform/serverless.tf` (modified).
- `infrastructure/terraform/terraform.tfvars.example` (modified).

### Pruebas preparadas, no ejecutadas

- `fog/test/physical-device.test.js` (created).
- `serverless/consumer/test/physical-integration.test.js` (created).
- `serverless/consumer/test/physical.test.js` (created).
- `serverless/ingestion/test/physical.test.js` (created).
- `backend/test/fog/ingestion.test.js` (modified).

### Documentación

- `fog/docs/physical-integration.md` (created).
- `fog/README.md` (modified).
- `infrastructure/terraform/README.md` (modified).
- `serverless/README.md` (modified).
- `serverless/consumer/README.md` (modified).

Keep focused tests with their implementation commits. Suggested order: shared
contract/authorization; durable local receipt; central physical processing/recovery;
monitoring; Terraform/configuration/documentation. No commits have been created.
