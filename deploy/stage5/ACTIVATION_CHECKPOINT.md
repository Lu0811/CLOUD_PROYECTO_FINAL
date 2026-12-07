# Stage 5.4.C — activation checkpoint

## Verified so far

Account ending 9787/us-east-1, existing default workspace/local state. Consumer,
serverless ingestion, DLQ archive and Scheduler were progressively enabled through
fresh reviewed plans. Legacy Express ingestion remains disabled. A confirmed optional
SNS email subscription was added through Terraform with owner authorization.
No replacement, deletion, retry-threshold reduction, queue purge or automatic redrive.

Live smoke exposed missing UPDATE grants needed by MySQL's existing FOR UPDATE
queries. Added UPDATE only on fog_event_identifiers, fog_processing_results and
fog_dlq_failures for fog_consumer, then verified locking-read permissions. No business
table grants/writes or schema reset. Grant instructions were corrected accordingly.

Actual pipeline run ID: stage54c-20261206. No prior local Fog containers/SQLite
files were found; three new independent named volumes were created, without touching
the unrelated existing volume. Actual AWS pipeline results:

* Arequipa 100, Lima 100, Cusco 100: 300 centrally processed events.
* Replaying all 300 locally yielded duplicates without new source records.
* Actual Docker network disconnection of Lima: 100 additional events persisted and
  remained pending; cloud heartbeat became stale. Reconnection drained automatically.
* Final pipeline dataset: Arequipa 100, Lima 200, Cusco 100; 400 unique events,
  400 processed results, zero local pending. All 400 originals remain in SQLite.
* Persisted queue-stage durable receipts: 100/200/100, total 400.
* An identical already-processed event resubmitted through API/SQS was observed as
  duplicate in consumer logs, without extra central rows/results.
* One immutable-content conflict for an already processed event was sent through
  API/SQS for natural retry/redrive. Failure ID/evidence are in the protected directory.
* First actual scheduled reconciliation completed with zero pending work, 400
  processed unchanged and exactly one intentionally stale heartbeat. The paused node
  was resumed after that check.

Two additional clearly separate synthetic pending records (run ID
stage54c-reconciliation-fixture) were subsequently inserted into Fog tables using
the existing repository, specifically to verify real scheduled work. They are not
part of the 400-event end-to-end dataset. Await the next real scheduled run and
natural DLQ redrive before claiming final completion.

SNS subscription confirmation is verified. CloudWatch partial_failure entered
ALARM; SNS metrics reported publication and technical delivery. The owner reported
receiving only the confirmation email, so receipt of the alarm email is NOT confirmed.

## Current operations and evidence

Protected runtime scripts/logs/evidence: `/private/tmp/hr-stage54c/` (0700). Key files:
`run.log`, `evidence.json`, `offline.json`, `queue-acks.json`, `duplicate-evidence.json`,
`failure-evidence.json`, `reconciliation-evidence.json`, `log-evidence.json`.
`cloud-final-check.mjs` is waiting read-only for the real archive and scheduled work;
it will write cloud-final-evidence.json on full validation. Do not fabricate results
from configured states. SQS visibility remains 180 seconds, redrive threshold five.

Docker nodes: hr-fog-cloud-arequipa, hr-fog-cloud-lima, hr-fog-cloud-cusco.
Volumes: hr-fog-stage54c-{node}-data. They now use hr-fog:stage54c-queue-metrics,
restart unless-stopped, 30-second heartbeats, protected token mounts and serve mode
(no automatic event generation). Cloud settings in fog/secrets/stage54b/{node}/cloud.env
are protected/ignored and now enable sync. Never delete volumes to repeat the demo.

Dashboard correction adds optional heartbeat queueAccepted from persisted SQLite
ACKs, validates it, and displays reported queue-acknowledged local events separately
from approximate visible SQS messages. Mixed/old missing reports remain unavailable.
Focused heartbeat check and TypeScript passed. Backend correction was deployed;
frontend correction deployment is in progress. Prior release rollback is preserved.

## Remaining final checks

Verify archive recoverability/hash, five actual consumer failures for the controlled
message, processed-event protection, real scheduled processing of the two fixtures,
402 final central events/results and no pending, final dashboard/API data, frontend
health, metrics/alarms/SNS status, all node heartbeats, and a full no-change Terraform
plan. No visual browser validation or alarm-email receipt is claimed yet. Stage 6
remains mandatory and untouched.

## Final verified completion — supersedes the in-progress notes above

The actual second scheduled execution processed the two separate fixtures.
Final RDS count: **402 unique events / 402 processing results / 402 processed /
zero pending**, comprising 400 full-pipeline events plus two reconciliation fixtures.
Business rule rejections and current failed/dead_letter event states are zero.
There is **one historical DLQ archive**: the immutable-content conflict belonged to
an already processed event, so its processed state was correctly preserved.

CloudWatch recorded exactly five consumer failures for that controlled message and
one successful identical cloud duplicate. Archive body recovery and SHA-256 integrity
were verified in RDS before considering the test complete. Main and DLQ queues have
zero visible and in-flight messages. Partial-failure, DLQ-recorded and stale-node
custom metrics were observed (7 retry records total: five controlled conflicts and
two recoverable initial infrastructure/permission failures). No safeguards were
shortened and no queue was purged/redriven manually.

The owner confirmed receiving an actual alarm email after confirming the subscription.
SNS publication/technical delivery were separately verified. Alarm states may lag
recovery until their normal evaluation windows; no manual state-reset was used.

All activation states are enabled except legacy Express ingestion, which remains
false. Four Lambdas are operational; mappings Enabled, Scheduler ENABLED. Final
Terraform plan exit 0, **99 managed resources**, including the optional email
subscription. No replacements, destructive cleanup or Stage 6 resources.

Final dashboard checks passed over HTTPS with existing administrator credentials:
401 anonymously, 200 with session, three online nodes, 400 reported queue ACKs,
402 processed central events, zero pending, one historical archive, available
approximate queue metrics and actual reconciliation metadata. Browser visual
inspection was not performed and is left to the owner below.

Minimal reporting correction was deployed so optional queueAccepted heartbeat data
is computed from persisted SQLite receipts, validated and shown as reported local
events with queue ACKs rather than SQS message totals. Existing volumes retained
100/200/100 records after container recreation; heartbeat interval is 30 seconds.
Focused heartbeat test, frontend type check and production deployment build passed.

Final backend release: 9f7ece53cbeb7650f2fcbb1377b850544b8596a041f1badc028896ebaba76771.
Final frontend release: 10f69913b5841308585271b932353b96ff0ac0b48c674f2a727d9ae2bdea8ce3.
Previous releases/rollback references were retained. Existing HTTPS/Nginx/auth and
business data were preserved. No new snapshot, secret rotation or endpoint was needed.

Sanitized exact results: `deploy/stage5/VALIDATION_RESULTS.json`. Detailed protected
operational evidence remains in /private/tmp/hr-stage54c (temporary files may be
cleaned by the OS). Tokens and active node env files stay protected under the existing
Git-ignored fog/secrets/stage54b paths; do not copy their values into reports/Git.

Owner visual check: open https://52.201.26.26, log in with the existing administrator
and select Administración -> Monitoreo Fog. Expect local counts 100/200/100, queue
ACKs 400, central processed 402, no pending, archive history 1 and actual latest
reconciliation. Visible queue depth is approximate; an empty DLQ does not erase
archive history. Three nodes should be online while Docker is running. Use
`docker exec hr-fog-cloud-lima node src/cli.js status` for local persisted evidence.
No additional event generation is necessary. Containers use serve mode and retain
configuration/persistence; owner may stop/start them without deleting named volumes.
If stopped, central metrics become stale/unreachable as designed.

Stages 4 and 5 functional cloud requirements are validated for this synthetic scope.
Human visual acceptance remains available to the owner; no full real payroll engine
or production-scale/load claim is made. Stage 6 ECS/Fargate remains mandatory and
has not started. No Git commits/pushes were performed.
