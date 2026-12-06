# Stage 5.4.B — completed deployment checkpoint

Account ending 9787, us-east-1, existing local backend/default workspace. No Git
writes, event submission, Lambda invocation, automatic redrive or Stage 6 work.

## Recovery and infrastructure

The interrupted apply had stopped with three failed private Lambda creations and
84 managed resource instances in state. The root cause was ENI IAM resource
restrictions: Lambda requires its six documented EC2 networking permissions on
Resource "*". consumer.tf/automation.tf now allow only these networking actions at
that scope; application SQS/Secrets/Logs permissions remain resource-specific.
No AdministratorAccess or manual IAM edits were used.

State backups and protected logs/plans are in `/private/tmp/hr-stage54b` (0700,
files 0600). Owner explicitly approved removing the stale developer-rule state
reference and importing existing rule sgr-060bd9276601b497e. The current public
IPv4 and existing /32 rule both matched 179.7.180.77. The ignored terraform.tfvars
allowed_client_cidr was updated accordingly. No duplicate rule or new ingress was
created; existing EC2/Lambda SG access was retained. MySQL has no unrestricted
IPv4/IPv6 ingress. RDS public accessibility remains unchanged.

Reviewed recovery plan: **14 create / 4 update / 0 destroy**, no replacements.
Updates: three Lambda execution-role policies and developer-rule description/tags
only, with unchanged CIDR/port. Apply succeeded: 14 added, 4 changed, 0 destroyed.
Final state: **98 managed resource instances**. A complete post-deployment plan
returned exit 0 (no changes). Four Lambdas are Active/Successful; both mappings
are Disabled, Scheduler DISABLED, Lambda ingestion flag false. Reserved concurrency
remains off; SQS mappings retain maximum concurrency two. HTTP API integration,
encrypted queues/180-second visibility, 12 alarms and SNS topic were verified.
Email subscription remains optional/unconfigured; no notification was sent.

## Database and credentials

Reused available pre-migration snapshot:
`hr-project-dev-pre-stage5-20261206202656`.
No duplicate snapshot or old-backup deletion. Manual snapshots can incur incremental
backup-storage charges; retain at least through Stage 5.4.C/rollback acceptance,
then review retention (for example seven days after validation) and obtain approval
before cleanup. Existing infrastructure/serverless recurring estimates are unchanged.

Read-only preflight confirmed sistema_rrhh, expected business schema, zero Fog
tables and no fog_consumer user. Direct access was unavailable, so administration
used the existing EC2 SSM tunnel and certificate-verified MySQL TLS, without changing
network access. Applied only 010 -> 011 -> 012 -> 013. Six Fog tables and the
reconciliation index were verified. No migration 009 or business-table writes.

Created fog_consumer with REQUIRE SSL and table-scoped Fog grants, verified all
six tables through its provisioned credential and verified SELECT on usuarios is
denied. Existing rrhh_app grants were inspected and preserved. Separate Fog auth
and database secret values were provisioned into the existing Terraform-managed
resources; existing application DB/JWT values were preserved, adding only the hashed
node registry. Secret versions/structures were verified without logging values.
The temporary database-password file was deleted after verification. No secret
values entered Terraform state, tracked files, command arguments or reports.

## Application and safer activation controls

Backend release:
`9876878b399b351329b5114351ccaf8f78bec8382f69d95a6d896b99623979a3`.
Frontend release:
`b29f919b8856a88e16cb394f4217db62d796e9d5853ca0c6f1845077ddfd16aa`.
Both deployed through existing private S3/SSM release workflows. Prior backend and
frontend references were preserved in the protected EC2 operational checkpoint
`/var/lib/hr-project/stage54b-rollback.json`; previous release directories remain.
Existing installer health-check rollback remains available. No Nginx redesign.

Automatic approval review initially rejected setting FOG_INGESTION_ENABLED=true
because it would also open Express event ingestion. Resolved with a local code
correction, verified before deployment:

* FOG_MONITORING_ENABLED=true independently enables heartbeat/monitoring.
* FOG_INGESTION_ENABLED=false keeps Express event ingestion closed (503 for an
  authenticated batch). Lambda ingestion independently remains disabled in Terraform.
* Launcher loads node registry for monitoring mode; installer preserves the new
  flag, freshness and nonsecret queue URLs. No static AWS credentials on EC2.

Focused local check: heartbeat 200 with Express batch 503 in telemetry-only mode.
Live checks: HTTPS page/health 200, existing protected development administrator
login succeeded, monitoring 401 anonymously and 200 with session. Registry has three
nodes; unique central events remain zero, archive/reconciliation schema is available,
and approximate queue metrics are available through the EC2 role. No heartbeat or
attendance event was generated for testing. Browser visual acceptance remains for
Stage 5.4.C. The SSM database tunnel was closed after verification.

## Fog configuration and next block

Protected, Git-ignored files (directories 0700, files 0600):
`fog/secrets/stage54b/{arequipa,lima,cusco}/node.token`, `registry.json`, `cloud.env`.
Each has independent identity and credentials. cloud.env identifies API ingestion,
separate application telemetry and token mount path; FOG_SYNC_ENABLED=false. No
SQLite database, volume or outbox was deleted/reset or synced. Do not print tokens
or commit these files. No running Fog container configuration was changed.

Stage 5.4.C must explicitly approve activation, retain existing node volumes and
configure an outbound-capable Compose network (the default offline file uses none).
Mount each token read-only with permissions readable only by the container's node
user, using the existing DB path/identity. Verify mount permissions before enabling
sync; host files stay protected. Enable consumer first, then ingestion, followed by
archive and Scheduler with configured monitored node IDs and optional confirmed
SNS email. Re-plan/review Terraform activation changes; do not reuse prior apply
plans. Controlled event/offline/idempotency/DLQ/alert demonstrations are still pending.

Rollback should disable traffic/triggers, restore prior application references if
necessary and retain database results/archives. Do not destroy infrastructure or
remove the only failure copy. Current main/DLQ retention is finite (4/14 days).
