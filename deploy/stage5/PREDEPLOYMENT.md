# Stage 5.4.A — actual pre-deployment review

Verified in the existing account `2672…9787`, us-east-1, default workspace, implicit
local backend and existing infrastructure/terraform/terraform.tfstate. No backend,
workspace, account, region or state was changed. The working tree was clean before
this review. STS initially failed on expired credentials; after the owner restored
the session, STS matched the state account and the complete plan succeeded.

## Reviewed plan and local corrections

Final protected plan (ephemeral local file, do not commit or share):
`/private/tmp/hr-stage54a-6bml2ir5/stage54a-final.tfplan`.
Directory mode 0700; plan/log/JSON files mode 0600. Review private detailed output
only locally. OS cleanup may remove temporary files; if absent, rebuild packages
and regenerate/review a complete plan rather than substituting an old plan.

**65 create / 0 update / 0 destroy / 0 replacement**. All existing resource actions
are unchanged. New resources include four Lambdas, HTTP API/integration/route/stage,
two SQS queues, two mappings, five execution/scheduler roles, six inline policies,
two private subnets/local route table, two SGs and scoped rules, one single-AZ
Secrets Manager endpoint, two secret metadata resources, Scheduler/group, SNS topic,
four log groups, five log filters and twelve alarms. No email subscription is planned.
Existing EC2 role gets a new read-only queue-metrics inline policy; existing RDS SG
gets a new consumer ingress rule. Existing resources themselves are not replaced.

Refresh differences were investigated: RDS latest_restorable_time advances;
EC2 public IP matches its managed EIP; EIP association attributes reflect the
separately managed association; app SG includes separately managed 80/443 rules;
IAM contains the existing backend-runtime inline policy; S3 includes its separately
managed expire-release-artifacts lifecycle. They require no corrective actions in
this plan. Existing RDS remains publicly accessible as before, protected by its SG
and TLS requirement; this block does not broaden/change that configuration.

Live read-only checks: RDS available / MySQL 8.4.13; EC2 running; two existing public
subnets; proposed private CIDRs do not overlap; zero existing interface endpoints;
no collisions for the new secret names. No secret values or database contents were
retrieved. Terraform's refresh also verified managed IAM/secret/network metadata.

Actual Lambda account concurrency/unreserved quota is **10**, not the assumed 1000.
The earlier function reservations would violate AWS's minimum unreserved pool.
`fog_use_reserved_concurrency=false` now uses the unreserved pool by default; the
SQS mappings still cap concurrent invocations at two each. Optional reservations
require a sufficiently increased account quota (AWS requires retaining 100
unreserved slots). No quota change was requested. Account-level contention can
throttle ingestion/processing during later testing; keep traffic low and check
capacity before activation. No guarantee of reserved reconciliation capacity is
claimed under this quota; transaction idempotency remains the correctness boundary.

New `fog_ingestion_enabled=false` causes the Lambda handler to return retryable 503
before credential lookup or SQS publication. This is separate from the backend
FOG_INGESTION_ENABLED setting that enables Express heartbeat/legacy routes. Initial
consumer mapping, archive mapping and Scheduler are also disabled. Added fog_dlq_url
output supplies the backend's second queue reference. No new infrastructure was
added just to satisfy IaC, and no public demonstration event was sent.

Both ZIPs were rebuilt from committed locks. The four packaged handlers/imports,
Terraform hashes, fmt and validate passed. The two focused ingestion tests also
passed, including disabled ingestion. Existing extensive suites were not repeated.

## Estimated incremental monthly cost

Assumptions: us-east-1, 730 endpoint hours, two new secrets, 12 standard alarms,
five low-cardinality custom metrics emitted for the full month, <=10,000 synthetic
events/month, a ten-minute schedule after activation and <=0.1 GB new logs. Ignore
Free Tier/credits to avoid understating exposure:

* Endpoint: 730 x USD 0.01 = USD 7.30, plus data processing/cross-AZ traffic.
* Two secrets: 2 x USD 0.40 = USD 0.80, plus API calls.
* Alarms: 12 x USD 0.10 = USD 1.20.
* Custom metrics: 5 x USD 0.30 = USD 1.50 if emitted throughout the month.
* Provisioned/monitoring baseline: approximately USD 10.80; budget roughly USD
  11–13 incremental/month for this low-traffic scenario including small usage charges.

Custom metrics can cost less while functions are inactive. Optional email delivery,
logs/requests/API Gateway/Lambda/SQS/SNS/Scheduler/transfer depend on actual usage.
Existing EC2/EBS/EIP/RDS/backups/artifact storage/backend secret costs continue and
are excluded from this incremental estimate. Existing credits/current balance were
not queried. No claim that everything is Free Tier is made. Prices/assumptions must
be rechecked for sustained load or region changes.

Sources: https://aws.amazon.com/privatelink/pricing/ ,
https://aws.amazon.com/secrets-manager/pricing/ ,
https://aws.amazon.com/cloudwatch/pricing/ .

## Stage 5.4.B — approval required, not executed

1. Approve the reviewed final plan and keep all activation flags false. The saved
   plan contains the exact variables/artifact hashes; changing configuration, email,
   hashes, node IDs or variable files requires a new plan/review. Do not repackage
   the ZIPs before applying that saved plan without regenerating it.

```bash
# Review locally; output may contain sensitive configuration:
terraform -chdir=infrastructure/terraform show /private/tmp/hr-stage54a-6bml2ir5/stage54a-final.tfplan
# Only in a subsequently authorized deployment block:
terraform -chdir=infrastructure/terraform apply /private/tmp/hr-stage54a-6bml2ir5/stage54a-final.tfplan
```

2. Before any RDS schema write, use an approved DBA/TLS connection to inspect
   database identity/version, SHOW TABLES LIKE 'fog_%', SHOW CREATE TABLE for any
   existing Fog tables, and current migration records if the deployment has one.
   There is no verified live migration ledger in this review; do not assume absent
   tables from local fixtures. Check SHOW GRANTS for existing runtime accounts.
3. Create an approved manual RDS snapshot and wait for available status; retain the
   current application artifact/configuration and confirm restore procedure. This
   backup operation is not authorized/executed in Stage 5.4.A.
4. With protected mysql login-path and approved RDS CA, apply only 010 -> 011 -> 012
   -> 013 in order. Never run 009, schema.sql or a migrations glob on production.

```bash
for migration in 010_fog_ingestion 011_fog_monitoring 012_fog_processing 013_serverless_monitoring; do
  mysql --login-path=approved-fog-dba --ssl-mode=VERIFY_IDENTITY \
    --ssl-ca="$RDS_CA_FILE" --database=sistema_rrhh < "database/migrations/$migration.sql" || break
done
```

   Verify each result/definition before proceeding. CREATE IF NOT EXISTS and the
   conditional index do not reconcile drift; stop on mismatch. MySQL DDL is not
   transactionally rolled back like event processing.
5. Create/configure fog_consumer through the DBA's protected channel with REQUIRE
   SSL and a random password. Existing-user/grants review must precede CREATE/ALTER.
   Minimum Fog grants are:

```sql
GRANT SELECT, INSERT, UPDATE ON sistema_rrhh.fog_ingested_events TO 'fog_consumer'@'%';
GRANT SELECT, INSERT, UPDATE ON sistema_rrhh.fog_event_identifiers TO 'fog_consumer'@'%';
GRANT SELECT, INSERT, UPDATE ON sistema_rrhh.fog_processing_results TO 'fog_consumer'@'%';
GRANT SELECT ON sistema_rrhh.fog_node_snapshots TO 'fog_consumer'@'%';
GRANT SELECT, INSERT ON sistema_rrhh.fog_dlq_failures TO 'fog_consumer'@'%';
GRANT SELECT, INSERT, UPDATE ON sistema_rrhh.fog_reconciliation_snapshot TO 'fog_consumer'@'%';
```

   Preserve the application's current HR grants. Ensure rrhh_app can read Fog
   monitoring/results/archive/snapshot tables and INSERT/UPDATE node heartbeats;
   existing database-wide DML grants may already suffice. Do not add employee or
   payroll privileges to the consumer.
6. Provision the new Fog-only auth secret as {"FOG_NODE_AUTH":[hashed registry...]}
   and the DB secret as {"host":"<RDS address>","database":"sistema_rrhh",
   "username":"fog_consumer","password":"<protected value>"}. Use protected
   external files/approved channels, not Terraform secret versions/outputs or shell
   literals. Preserve existing backend secret fields; add the same hashed registry
   for Express heartbeat authentication. Raw node tokens belong only on their nodes.
7. Deploy the existing backend/frontend release workflows (deploy/ec2/deploy.py and
   deploy/ec2/deploy-frontend.py) only after approval. Packaging already includes
   the shared contract, new monitoring code/dependencies and dashboard. npm run
   build uses the previously verified Webpack command. Existing HTTPS/Nginx and
   administrator JWT authorization need no redesign. Configure protected backend
   runtime.env with FOG_INGESTION_ENABLED=true, desired heartbeat freshness,
   FOG_MAIN_QUEUE_URL/fog_queue_url and FOG_DLQ_QUEUE_URL/fog_dlq_url. Installers
   preserve these settings. Do not put tokens or database passwords in runtime.env.

## Stage 5.4.C — staged activation and validation

Use reviewed Terraform changes/plans for activation. Configure optional email and
fog_monitored_node_ids, then confirm the email subscription. Enable main consumer
first; verify connectivity/permissions/TLS, then open ingestion and send tiny
synthetic batches. Validate queue ACK vs inbox vs final processing before scaling
to three nodes. Set each node's FOG_SYNC_URL to the API output, FOG_TELEMETRY_URL to
existing application HTTPS /api/fog/v1/heartbeat and its independent token file.

Demonstrate 300 unique synthetic events, duplicate/repeated processing, an actual
single-node network outage with continued local persistence, automatic recovery and
fresh/stale dashboard behavior. Enable archive mapping, then exercise a controlled
failure to actual DLQ, durable archive/removal, processed-state protection and
recoverable original body. Enable Scheduler last, verify bounded reconciliation,
stale-node metrics and SNS alarm delivery. Approximate queue depth is not unique
processed-event count. No real employee/biometric data is appropriate.

Rollback: disable ingestion, schedule and mappings with approved configuration
changes; preserve pending messages, database results and failure archives. Restoring
application code does not justify dropping tables or the only recoverable DLQ copy.
Queues have finite retention (main four days, DLQ fourteen); plan recovery before
expiry. Disabled automation still incurs endpoint/secret/alarm charges. Do not use
terraform destroy or disable TLS/state locking as a rollback shortcut.

Approval assessment: the corrected plan is additive and suitable for conditional
infrastructure-only approval. Apply-time IAM/network/service checks and low regional
Lambda capacity remain real risks; a successful plan is not a deployment guarantee.
No traffic/automation approval is implied. Migration, secret, backup and application
steps remain separately controlled work for Stage 5.4.B/C.
