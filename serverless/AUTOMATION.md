# Stage 5.3 — event automation and monitoring

Local implementation only. No AWS notifications, subscriptions, invocations,
deployment, live plan, RDS migrations or Git writes were performed.

## Responsibilities and safety

Scheduler invokes the dedicated reconciliation Lambda every 10 minutes by default.
`fog_automation_enabled=false` keeps it disabled. It selects at most 50 synthetic
pending events, reuses the consumer's transaction and rule, stops starting work near
its deadline and samples at most 50 processed events for missing results. Migration
013 supplies the synthetic/status/time index so real events do not starve eligible
synthetic work. This is a bounded sample, not a full database integrity audit. The
summary is a singleton snapshot (run/time/status/counts), not unbounded run history.
Failures store a sanitized failed summary when possible; a database/secret outage
may leave the previous summary, while Lambda Errors signals the failed invocation.

Configure `fog_monitored_node_ids` explicitly with the node registry's nonsecret
IDs. Up to 100 heartbeat snapshots are read; missing or old receipts count as stale.
An empty list disables scheduled stale-node detection rather than inventing nodes.
The existing dashboard independently retains its registry/freshness semantics.
Reconciliation uses a single reserved execution and bounded DB locks. Consumer and
reconciler share row locks, uniqueness and the same transactional callback. Neither
failed nor dead_letter states are selected/reset. A new transaction-time guard
prevents processing an event marked dead_letter while a reconciliation selection
or normal delivery was in flight. No automatic redrive loop is introduced.

The dedicated DLQ Lambda receives only the configured DLQ through Lambda-managed
polling (`fog_dlq_archive_enabled=false` by default), with partial batch responses.
It confirms the source ARN and archives the exact body in base64, body hash, DLQ
message ID, available event/node identity, source ARN, attributes and receipt time.
Malformed messages retain their recoverable body with nullable identities. The
archive key is SHA-256(queue ARN + message ID); duplicates reuse the archive, while
same-key/different-body conflicts retry. IDs refer to the DLQ delivery; an upstream
SQS ID is not invented when redrive metadata does not expose it. Event IDs remain
in the body whenever supplied.

Archive insertion and conditional state update commit together before SQS success.
Only a matching event-ID alias and immutable content hash can mark a pending/failed
event dead_letter. Processed events are never overwritten. A message with no inbox
row is still archived without inventing ingestion or processing. Technical failures
return the SQS record for retry; logs omit bodies and raw exceptions.

**Successful archive acknowledgment removes that message from the DLQ.** The RDS
archive becomes the recoverable copy, so back up these tables and retain them until
manual investigation/recovery is completed. Do not casually purge archives. A
persistently failing archiver leaves messages in DLQ, subject to its 14-day retention;
alarms require operator action before expiry. No automatic redrive/replay is added.
To investigate, use an approved DBA connection to select one failure_id and export
`FROM_BASE64(body_base64)` to a protected local file. Inspect and correct causes
before any explicitly approved resubmission. Existing dead_letter events require
an explicit reviewed recovery procedure; normal consumers intentionally refuse to
reset them. No archive body is exposed through the HR monitoring API.

## AWS resources, alerts and costs

Reconciliation and DLQ functions reuse the consumer artifact, private subnets,
consumer SG, TLS pool and database secret/endpoint. Each has a dedicated IAM role;
only the archiver role has DLQ polling permissions. The endpoint policy admits the
new roles while preserving existing consumer/EC2 access. No additional VPC endpoint,
NAT or proxy is introduced. Peak DB connections are bounded by one per environment:
consumer 2 + archiver 2 + reconciliation 1, excluding existing backend connections.
DLQ visibility becomes 180 seconds for its 30-second handler.

SNS has an optional `fog_alert_email` subscription. The recipient must confirm it
during an approved deployment. CloudWatch publishes alarm actions directly to SNS;
private Lambdas never call SNS, so no SNS endpoint is needed. Alerts occur on alarm
state transitions, not per normal event. Native alarms cover main queue age, visible
DLQ depth, ingestion/consumer/reconciliation/archive Errors and consumer Throttles.
Native errors use two five-minute periods to target persistence. Queue age defaults
to 600 seconds and is configurable. Missing data is not breaching for low traffic.

Low-cardinality log metrics cover partial consumer failures (successful Lambda
invocations can still fail records), durable DLQ archives, archive partial failures,
reconciliation rule failures and stale nodes. One ten-minute breaching period
signals them. A fast-drained DLQ remains observable through archive metrics and the
persistent archive count. These custom metrics use a project/environment namespace,
no event/node dimensions. New log groups retain seven days. Threshold tuning and
live delivery remain Stage 5.4 checks. No subscription or notification was sent here.

New recurring charges can include standard CloudWatch alarms/custom metrics/logs,
Scheduler/Lambda invocations and SNS delivery/requests. No new fixed interface-endpoint
charge is added beyond Stage 5.2. Confirm regional pricing and account credits before
approval; this is not a live billing estimate. Disabled schedules/mappings do not
remove alarm/metric/log resource charges.

## Dashboard and configuration

Existing administrator JWT authorization and polling are unchanged. The dashboard
shows central processed/failed/dead_letter states, final synthetic rule rejections,
historical DLQ archives and latest reconciliation time/status. Backend query failures
or missing migration 013 are shown as unavailable, not fabricated zeros. A failed
rule outcome remains distinct from infrastructure errors, which may have no DB row.

Optional `FOG_MAIN_QUEUE_URL` and `FOG_DLQ_QUEUE_URL` enable server-side read-only
GetQueueAttributes through the standard AWS credential provider chain. Results are
cached/coalesced for 60 seconds, time-bounded and null on failure. The EC2 role receives
only GetQueueAttributes on the two queues; future ECS task roles can use the same
policy. The installer preserves these nonsecret URLs. No AWS credentials reach the
browser. Displayed depths mean approximate visible messages, excluding in-flight
records; they are not unique event totals. Without configuration/local AWS access,
values are unavailable. Cumulative SQS-accepted event totals are also unavailable:
local ACK counts may represent queue or inbox, and depth cannot substitute for them.
The UI states that limitation explicitly.

## Provisioning and Stage 5.4 sequence — not executed

1. Review artifacts, DB backups, schema compatibility and Terraform diff. Rebuild
   ingestion and consumer ZIPs before any authorized plan. Existing consumer mapping
   and both new automation switches remain false.
2. Apply only reviewed additive migrations 010 -> 011 -> 012 -> 013 through an
   approved DBA channel (never 009). Inspect SHOW CREATE/index definitions before
   repeating; IF NOT EXISTS cannot reconcile drift. Migration 013 also conditionally
   creates idx_fog_reconcile on the existing inbox.
3. Extend the dedicated runtime user's grants:

```sql
GRANT SELECT ON sistema_rrhh.fog_node_snapshots TO 'fog_consumer'@'%';
GRANT SELECT, INSERT, UPDATE ON sistema_rrhh.fog_dlq_failures TO 'fog_consumer'@'%';
GRANT SELECT, INSERT, UPDATE ON sistema_rrhh.fog_reconciliation_snapshot TO 'fog_consumer'@'%';
```

   Keep existing Stage 5.2 Fog-only grants. The existing backend account needs SELECT
   on the new operational tables and processing results for the dashboard. Review
   actual grants rather than broadening access to employee/payroll tables.
4. Provision existing dedicated secrets through protected files outside Terraform.
   Configure monitored node IDs, optional email and backend queue URLs from Terraform
   outputs. Confirm email subscription. Deploy reviewed code/infrastructure only
   with explicit approval. Validate dashboard unavailable/local behavior first.
5. Enable the main consumer, validate processing and conflicts, then enable the DLQ
   archive and test recoverable removal, and finally enable Scheduler. Verify SNS,
   partial-failure metrics, stale-node signal and reconciliation snapshot. For
   rollback disable schedule/mappings and retain archives/results; do not delete
   the only recoverable failure copy. E2E AWS behavior belongs to Stage 5.4.

```bash
npm --prefix backend ci --ignore-scripts
node serverless/consumer/test/run-local.mjs serverless/consumer/test/automation.test.js
npm --prefix serverless/consumer run package
npx tsc --noEmit --incremental false
terraform -chdir=infrastructure/terraform fmt -check automation.tf consumer.tf serverless.tf
terraform -chdir=infrastructure/terraform validate
# Only after authorization for a live plan:
terraform -chdir=infrastructure/terraform plan -out=stage53.tfplan
```

The focused test uses only disposable local MySQL with a clean environment. It
checks bounded/idempotent reconciliation, concurrent normal processing, stale nodes,
archive deduplication and malformed-body recovery, processed-state protection,
dead-letter race protection, partial archive failures and persisted monitoring data.
No full prior suite or live AWS invocation is needed for this block. Public archive
access, automatic redrive, real payroll processing and ECS/Fargate are out of scope.

## Actual verification

The single focused automation/MySQL test passed, including real persisted monitoring
aggregates and unavailable local AWS metrics. TypeScript validation, handler syntax,
all three packaged handler imports and Terraform fmt/validate passed. No full Fog,
ingestion or prior consumer suite was rerun. SQL SUM aggregates are normalized to
numbers at the monitoring boundary, and new reconciliation timestamps include UTC.
Browser/cloud visual validation and real alarm delivery remain Stage 5.4 work.
