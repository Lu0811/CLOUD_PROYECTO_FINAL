# Stage 5.1 — queue-backed ingestion

Latest acceptance: [ADMS emulated end-to-end in AWS](../deploy/physical/ADMS_CLOUD_VALIDATION.json). Central
physical flags are enabled; the temporary node is stopped and its central token
revoked. Hardware interoperability remains pending. Older activation-off notes
below retain their historical/default scope.

Current deployment status: [consolidated Physical Fog evidence](../deploy/physical/README.md).
Lambda/IAM and ECS deployed; physical flags remain off. Real hardware and physical
ADMS-to-RDS acceptance are pending. Earlier stage notes below are historical.

Physical integration is deployed with physical activation disabled. See [Physical Fog Integration](../fog/docs/physical-integration.md) for the unified
pipeline, authorization, technical receipts and future validation/activation.
The historical stage notes below retain their original validation scope.

Implemented locally only. No AWS API write, Terraform plan/apply/state change,
RDS connection or migration was performed. Stage 5.2/5.3/5.4 and Stage 6 remain future work.

## Components and semantics

API Gateway HTTP API -> Node.js 24 ARM64 Lambda (outside VPC) -> encrypted Standard
SQS -> future consumer -> RDS. A dedicated Secrets Manager resource contains only
`{"FOG_NODE_AUTH":[...]}` with the existing per-node hashed registry format. There
is no secret version/value in Terraform. Lambda caches this registry for 30 seconds;
rotation/revocation must allow for that delay. Database secrets are inaccessible to
its execution role. The role permits SendMessage to one queue, GetSecretValue to one
secret and writes to its own precreated log group only. Service-role trust uses the
standard Lambda service principal; API invocation is restricted to the specific API
and route through Lambda's resource permission. No broad AWS managed policy is used.

The handler reuses Fog normalization/hash validation, per-node auth and batch
service. POST `/api/fog/v1/events/batch` accepts the existing version 1 contract,
100 events / 512 KiB, scoped node/branch/device identities and preserved payload,
source timestamps, hashes and preliminary results. Each SQS JSON message is version
1 with `event`, `payloadHash`, `contentHash`, `localResult`, `enqueuedAt`.

Each confirmed SendMessage produces the existing durable receipt with additive
`acceptanceStage:"queue"`, SQS MessageId as receiptId and `processingStatus:"not_started"`.
Express receipts add `acceptanceStage:"inbox"` and retain their existing pending
processing semantics. Original event/source IDs stay unchanged across retries;
SQS message IDs are transport receipts, not deduplication keys. No queue ACK claims
MySQL persistence or authoritative processing. Failure/unknown confirmation returns
per-event retry without a receipt. Lambda stops attempting sends near its execution
deadline, leaving remaining events retryable. Publication is sequential and bounded
by SDK timeouts; a large batch can require multiple retries. No database or final
processing dependency is added. Malformed requests/auth failures retain HTTP errors.
Logs contain aggregate counts only, never tokens or event payloads.

At-least-once delivery permits duplicates after lost ACK/ambiguous sends. The future
consumer must use stable IDs/source keys and transactional uniqueness from migration
010, preserve raw/preliminary data and separately record persisted/processed/failure
states. DLQ/redrive is configured but has no effect until a consumer receives
messages. No consumer mapping, SNS, EventBridge, networking or Fargate resources are
created in this block. Dashboard central counts still mean actual inbox records;
Fog's accepted count can now include queue acceptance before central persistence.

## Local validation and packaging

```bash
npm --prefix serverless/ingestion ci --ignore-scripts
npm --prefix serverless/ingestion test
npm --prefix serverless/ingestion run package
terraform -chdir=infrastructure/terraform fmt -check serverless.tf serverless-variables.tf
terraform -chdir=infrastructure/terraform validate
```

Packaging uses locked SDK v3 versions, an explicit source allowlist and sorted ZIP
entries with fixed timestamps/modes. Python 3 and npm are required. Artifact:
`serverless/build/ingestion.zip`; build contents/node_modules are ignored. Shared
contract/auth modules are copied preserving their directory layout; no database
configuration, environment files, node data, credentials or backend services enter
the archive. Terraform deploys the artifact using its base64 SHA-256 hash. Rebuild
before planning after code/dependency changes. No AWS credentials are needed for
packaging/unit tests. Existing root providers/cache were used for local validation;
no backend configuration or state migration is necessary.

## Manual future deployment — not executed

1. Review the diff, package and Terraform outputs using the existing root/state.
   A supported Lambda Node.js 24 runtime was confirmed against official AWS docs.
2. When authorized for live planning, use the existing variable files and credentials:

```bash
terraform -chdir=infrastructure/terraform plan -out=stage51.tfplan
```

   Review all existing-resource changes; do not apply automatically. No target-based
   partial deployment or separate state is proposed.
3. After separately approved provisioning, generate node credentials with the existing
   offline provisioning utility. Copy only the hashed registry array into a protected
   local JSON document `{"FOG_NODE_AUTH":[...]}` outside Git. Provision the secret
   value manually using a file, avoiding secret literals in shell history:

```bash
aws secretsmanager put-secret-value --secret-id '<fog_auth_secret_arn>' \
  --secret-string file:///absolute/protected/fog-auth.json
```

   This is a future AWS write requiring approval. Never copy DATABASE_URL/JWT_SECRET
   into this Fog-only secret. Retain each raw token only on its authorized Fog node.
4. Configure nodes independently:

```text
FOG_SYNC_ENABLED=true
FOG_SYNC_URL=<fog_ingestion_url output>
FOG_TELEMETRY_URL=https://<existing-app-host>/api/fog/v1/heartbeat
FOG_SYNC_TOKEN_FILE=/run/secrets/node.token
```

   `FOG_TELEMETRY_URL` is the full heartbeat URL; set it explicitly when changing
   ingestion to API Gateway. API Gateway implements no telemetry route. Without an
   override, the existing Express heartbeat derivation remains backward compatible.
   TLS verification remains required; no AWS credentials/SDK are needed on nodes.
   Migrations 010/011 and existing Express heartbeat deployment still require their
   own approval before live monitoring. No migration 009 is involved.

## Costs and limitations

No new resources have been deployed. Proposed resources incur API requests, Lambda
usage, SQS requests/storage, one secret and limited-retention logs. No NAT, RDS Proxy
or duplicate VPC/RDS/EC2 is introduced. Throttling defaults to 5 requests/second and
burst 10; review cost/capacity before enabling real traffic. This is not a current
billing estimate. Main retention is four days, DLQ fourteen days, visibility 180
seconds, maximum receives five. Do not enqueue required data before Stage 5.2/5.4
consumer readiness: messages expire even without a consumer. No DLQ alarms or
notification automation are claimed; these belong to Stage 5.3. E2E AWS behavior,
regional quotas and load remain unverified until Stage 5.4. The pipeline requires
no EC2 filesystem/systemd dependencies and remains separate from future Fargate
application hosting.

References: [Lambda Node.js runtimes](https://docs.aws.amazon.com/lambda/latest/dg/lambda-nodejs.html),
[SQS SendMessage](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/APIReference/API_SendMessage.html).

Stage 5.2 consumer, transaction semantics, local replay and provisioning: [consumer guide](consumer/README.md).

Stage 5.3 schedule, DLQ archival, alerts and monitoring: [automation guide](AUTOMATION.md).

Stage 5.4.A reviewed plan, actual quota correction and deployment gates: [pre-deployment review](../deploy/stage5/PREDEPLOYMENT.md). Initial ingestion is now disabled by default via `fog_ingestion_enabled`; reserved concurrency is opt-in via `fog_use_reserved_concurrency` because the inspected account quota is 10.
