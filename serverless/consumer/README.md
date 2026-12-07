# Stage 5.2 — authoritative synthetic processing

Latest acceptance: [ADMS emulated end-to-end in AWS](../../deploy/physical/ADMS_CLOUD_VALIDATION.json). Central
physical flags are enabled; the temporary node is stopped and its central token
revoked. Hardware interoperability remains pending. Older activation-off notes
below retain their historical/default scope.

Current deployment status: [consolidated Physical Fog evidence](../../deploy/physical/README.md).
Lambda/IAM and ECS deployed; physical flags remain off. Real hardware and physical
ADMS-to-RDS acceptance are pending. Earlier stage notes below are historical.

Physical integration is deployed with physical activation disabled. See [Physical Fog Integration](../../fog/docs/physical-integration.md) for the unified
pipeline, authorization, technical receipts and future validation/activation.
The historical stage notes below retain their original validation scope.

Implemented and tested locally only. No AWS deployment, plan/apply, state mutation,
RDS connection or migration was executed. No Stage 5.3/6 implementation is included.

## Processing and persistence

The SQS Lambda handler validates the version 1 queue envelope and shared Fog contract,
then uses the existing MySQL repository with an optional transactional processing
callback. Express ingestion does not supply this callback and retains its behavior.
Event, ID aliases, processing result and final state commit together. Duplicate
IDs/source aliases share one canonical result; conflicting immutable content is a
failed SQS record, never a successful duplicate. Repeated delivery after commit is
idempotent. Database/lock failures roll back and return ReportBatchItemFailures.
No code manually deletes SQS messages. If commit succeeds but its reply is lost,
redelivery finds the committed result. A transaction failure cannot leave an accepted
new event without its result. Existing pending events can be processed in place.

Cloud rule `synthetic-cloud-v1` independently verifies original/UTC timestamp
consistency, membership in the packaged synthetic worker catalog and source-declared
entry/exit/unknown direction. It produces validated_entry, validated_exit or
undetermined, with explicit reason, rule/catalog version and processing timestamp.
It deliberately does not reuse the preliminary result as truth, infer punch ordering,
pair shifts, assign salary or calculate authoritative lateness. The result is final
for this isolated synthetic validation scope, not a real HR attendance calculation.
In the synthetic rule, unknown workers and invalid direction/time produce auditable
failed outcomes. Explicitly authorized physical events use the separate
`physical-receipt-v1` rule when enabled, with unresolved workers retained for review. Real workers are never invented or mapped from demo IDs.

Migration 012 adds fog_processing_results (one PK/FK result per canonical event),
JSON result, rule version, outcome and timestamp. Apply 010 -> 011 -> 012 only after
backup/review; do not run 009 or schema.sql on RDS. Existing 010/011 are unchanged.
CREATE IF NOT EXISTS does not reconcile schema drift: inspect SHOW CREATE before
repeating. Runtime only touches Fog tables. States:

* pending: inbox persisted but not processed.
* processed: final synthetic result and event status committed together; SQS success.
* failed: final deterministic rejection committed with reason; SQS failure returned
  for retry/redrive. Replays retain the original result rather than changing rules.
* dead_letter: reserved for confirmed redrive reconciliation in Stage 5.3. This
  consumer never sets it speculatively. Invalid envelopes or DB outages can enter
  DLQ without any RDS row. Technical failures may have no stored failure result.

Monitoring adds processed/failed counts to its existing central summary without
frontend redesign. Queue receipts, central persistence, processing and DLQ remain
separate. There is no exactly-once claim or global ordering assumption.

## Connectivity and provisioning — future approved operations only

The repository has only public subnets. consumer.tf adds two dedicated private
subnets and a local-only route table in the existing VPC; review CIDR overlap with
actual variable values before planning. It leaves existing RDS public/private
configuration and backend SG rules unchanged. Consumer SG allows only MySQL to
RDS and HTTPS to the Secrets Manager endpoint SG. No direct public ingress, NAT,
SQS endpoint, proxy or new VPC/RDS is needed. Lambda-managed SQS polling does not
run through the function's subnet network.

A single-AZ Secrets Manager interface endpoint with private DNS restricts access
to the consumer role and its Fog-only database secret. Because private DNS also
affects existing EC2 clients, endpoint SG/policy separately preserve the existing
application role’s read access to its existing backend secret. No consumer access
to that secret is granted. Both Lambda AZs depend on
this endpoint AZ: an outage there can prevent secret retrieval; cross-AZ traffic
may apply. This is an explicit academic-cost trade-off, not high availability.
The existing public RDS setting is not changed to enable this consumer.

Dedicated secret schema (value is provisioned outside Terraform/state):

```json
{"host":"<existing-rds-host>","database":"sistema_rrhh","username":"fog_consumer","password":"<random-password>"}
```

Use an approved DBA connection with TLS identity verification after applying 012:

```sql
CREATE USER 'fog_consumer'@'%' IDENTIFIED BY '<secure-random-password>' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE ON sistema_rrhh.fog_ingested_events TO 'fog_consumer'@'%';
GRANT SELECT, INSERT, UPDATE ON sistema_rrhh.fog_event_identifiers TO 'fog_consumer'@'%';
GRANT SELECT, INSERT, UPDATE ON sistema_rrhh.fog_processing_results TO 'fog_consumer'@'%';
```

Execute through a protected DBA channel; placeholders are not executable credentials.
If user exists, review SHOW GRANTS instead of blindly recreating/rotating it. No DDL,
HR table or global grants are required. Provision the dedicated Terraform-managed
secret with an external protected JSON file via the approved Secrets Manager process.
Do not reuse the database administrator, backend JWT secret or node-auth secret.

Runtime checks host/database/user against nonsecret configuration, verifies TLS
identity with the packaged public official RDS CA bundle, and reuses one connection
per warm environment. Secrets/pool refresh every minute; rotate with operational
coordination. Total reserved concurrency is two; event-source maximum is two. Lock
wait is two seconds with the repository's bounded retries; connection timeout is
three seconds. Failures/timeouts are retried rather than acknowledged. Update the
public CA bundle from the official AWS trust store before expiry/CA rotation.

IAM allows queue polling actions for the existing queue, reading only the database
secret, writing only its log group and necessary EC2 ENI actions. Describe actions
need wildcard resources; ENI mutation scope is account/region with Create constrained
to the defined subnet and SG resources. No SDK calls to business APIs are present.

Mapping defaults: disabled (`fog_consumer_enabled=false`), batch 10, window zero,
timeout 30, partial failures enabled. Existing 180-second visibility is six times
30 seconds. Enable only after migrations, secret, grants and reviewed infrastructure
are ready. API ingestion remains outside the VPC. Lambda/Fargate application hosting
and this queue pipeline stay independent of EC2/systemd/local persistent files.

## Focused local commands

```bash
npm --prefix serverless/consumer ci --ignore-scripts
node serverless/consumer/test/run-local.mjs
npm --prefix serverless/consumer run package
terraform -chdir=infrastructure/terraform fmt -check consumer.tf
terraform -chdir=infrastructure/terraform validate
# Later, only after authorization for a live plan:
terraform -chdir=infrastructure/terraform plan -out=stage52.tfplan
```

The focused runner uses one fresh loopback MySQL/tmpfs container on port 33061,
random credentials, clean child environment and no production config imports. It
creates only Fog tables and a test marker; authoritative HR tables do not exist.
It generates a fresh 300-event synthetic dataset (previous demo DB is not assumed),
verifies concurrency/partial responses, injects result-insert failure to prove full
rollback, recovers, then explicitly replays the remaining pending node records
through the same transaction callback. A second replay does nothing. Cleanup removes
only the named disposable container. Test-only binary logging is disabled to allow
fault-injection triggers without granting SUPER.

For an explicitly retained equivalent local test DB, the controlled CLI is:

```bash
NODE_ENV=test node serverless/consumer/replay-local.mjs --node-id fog-test --limit 300
```

Set FOG_CONSUMER_TEST_PASSWORD and FOG_CONSUMER_TEST_MARKER securely in that terminal.
The CLI fixes host/port/database to localhost:33061/fog_processing_test, rejects
DATABASE_URL, and verifies the marker/database before selecting only simulated,
pending events for the explicit node and bounded limit. It cannot target RDS. The
normal test runner does not retain its DB or print credentials. Recreate fixtures
with the runner for the repeatable demonstration instead of copying data to RDS.

Packaging preserves import layout, locked dependencies and reproducible ZIP metadata
using an explicit allowlist. Artifact: serverless/build/consumer.zip. No replay tools,
tests, dotenv, backend credentials or unrelated services are packaged. Public CA
source: https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem.

## Cost and remaining work

Nothing was provisioned. A deployed single-AZ interface endpoint introduces an
estimated USD 0.01/hour (~USD 7.30 per 730-hour month), plus data processing and
possible cross-AZ transfer; confirm region pricing before approval. A separate
Secrets Manager secret, requests, Lambda and limited-retention logs add usage costs.
No NAT or RDS Proxy fixed charge is added. Disable the mapping before rollback and
retain data/results; mapping disablement does not remove endpoint charges.

Stage 5.3 must reconcile actual DLQ state (including records absent from RDS), add
SNS/EventBridge/alarms and dashboard metrics. Stage 5.4 must validate live TLS,
network permissions, reserved-concurrency quotas, end-to-end retry/redrive and costs.
No live AWS behavior or full production attendance engine is claimed.

References: [SQS visibility](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-configure.html),
[PrivateLink pricing](https://aws.amazon.com/privatelink/pricing/).

## Actual local verification

One focused composite MySQL test passed: four concurrent deliveries, successful
redelivery, ID conflict, malformed record, partial batch failures, trigger-induced
result insert rollback, recovery, 298 explicitly selected pending records completing
300 processed events, second replay zero, persisted unknown-worker rejection and
temporary database failure. No business tables were created in that fixture.
Consumer ZIP packaging and packaged handler import passed. Terraform fmt/validate
passed locally. No full Stage 4/5.1 suite or live cloud validation was repeated.
