# Terraform Infrastructure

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

This directory contains the Terraform configuration for the HR system's AWS infrastructure.

The current scope is **Stage 1 - Database Infrastructure: RDS deployed and core application validated; migration 009 pending approval**. All thirteen Terraform resources are deployed. The database is initialized through migration 008, and the original local application connects successfully to RDS over verified TLS. Full migration completion remains pending because 009 is unchanged and has a known invalid table reference.

## Environment requirements

- Terraform `>= 1.11.0, < 2.0.0` (development version: `1.16.4` on macOS ARM64).
- AWS CLI v2 (development version: `2.37.6`) with an existing AWS authentication configuration.
- Internet access to download the AWS provider during initialization and to verify AWS authentication.
- MySQL Client `8.4.13` is installed for future database connectivity checks; it is not required for the current Terraform validation.

## AWS provider

`versions.tf` declares the official `hashicorp/aws` provider with the version constraint `~> 6.0`. `terraform init` selects a compatible version and records it in `.terraform.lock.hcl`. Keep that lock file in Git to preserve the selected provider version.

`providers.tf` sets the AWS Region from `var.aws_region` and configures these default tags for supported resources:

| Tag | Value |
| --- | --- |
| `Project` | `var.project_name` |
| `Environment` | `var.environment` |
| `ManagedBy` | `Terraform` |

## Variables

| Variable | Type | Default | Purpose |
| --- | --- | --- | --- |
| `aws_region` | `string` | `us-east-1` | AWS Region for the infrastructure. |
| `project_name` | `string` | `hr-project` | Project identifier for resource tags. |
| `environment` | `string` | `dev` | Deployment environment for resource tags. |
| `vpc_cidr` | `string` | `10.0.0.0/16` | VPC IPv4 address space, including future private subnets. |
| `public_subnet_cidrs` | `map(string)` | `{ a = "10.0.1.0/24", b = "10.0.2.0/24" }` | Two public subnet CIDRs keyed by stable identifiers. |
| `availability_zones` | `map(string)` | `{ a = "us-east-1a", b = "us-east-1b" }` | Two different Availability Zones, using the same keys. |
| `allowed_client_cidr` | `string`, sensitive | Required, no default | Developer public IPv4 address with a `/32` prefix. |
| `rds_engine_version` | `string` | `8.4.13` | Verified, orderable MySQL 8.4 patch version. |
| `rds_instance_class` | `string` | `db.t4g.micro` | Development instance class. |
| `rds_allocated_storage` | `number` | `20` | gp3 storage in GiB, without autoscaling. |
| `rds_database_name` | `string` | `sistema_rrhh` | Initial, empty application database. |
| `rds_master_username` | `string` | `dbadmin` | Administrative username; no password input. |
| `rds_deletion_protection` | `bool` | `true` | Database deletion protection. |
| `rds_final_snapshot_identifier` | `string` or `null` | `null` | Defaults to `hr-project-dev-db-final`; choose a unique name before deletion. |

CIDR variables validate IPv4 syntax. Both maps must have exactly keys `a` and `b`, with distinct CIDRs and different, non-empty zone names. When overriding defaults, ensure the subnets do not overlap and are contained in the VPC, and verify that both zones belong to the selected Region and are available to the account.

`terraform.tfvars.example` contains only example values and can be versioned in Git. Terraform does not load the `.example` file automatically. Copy it only if a local variable file does not already exist, then replace its documentation-only address with your public IPv4 `/32`:

```bash
cp terraform.tfvars.example terraform.tfvars
chmod 600 terraform.tfvars
```

Keep the real address exclusively in Git-ignored `terraform.tfvars` or the process environment (`TF_VAR_allowed_client_cidr`). Do not commit it. The variable rejects IPv6, prefixes other than `/32`, and the unspecified address. If your public address changes, update the local value and review a new plan. Never use `0.0.0.0/0`. The sensitive marker hides normal CLI output; local state and saved plans still contain the value and must remain private.

## AWS authentication

The provider uses the standard AWS credential chain, including existing environment credentials or the shared configuration and credentials files used by AWS CLI. No credentials or profile names are embedded in Terraform. If needed, select an already configured profile through the shell's `AWS_PROFILE` environment variable.

Check the existing session with:

```bash
aws sts get-caller-identity
```

If authentication fails or the session has expired, report the result and skip `terraform plan`. Continue with local validation after the provider has been installed. This stage does not initiate an interactive login, generate credentials, or change global AWS CLI configuration.

## Initialization and validation

Run these commands from the repository root:

```bash
cd infrastructure/terraform
terraform fmt
terraform init
terraform validate
terraform fmt -check
```

Initialization downloads the provider and generates `.terraform.lock.hcl`; it does not provision AWS resources. The `.terraform/` directory, state files, local variable files, and saved plans are ignored by Git, while `.terraform.lock.hcl` remains trackable.

After `aws sts get-caller-identity` succeeds, verify the requested zones using this read-only command:

```bash
aws ec2 describe-availability-zones \
  --region us-east-1 \
  --filters Name=zone-name,Values=us-east-1a,us-east-1b \
  --query 'AvailabilityZones[].{Name:ZoneName,State:State,OptInStatus:OptInStatus}'
```

Both zones were verified as `available` and `opt-in-not-required` for the current account on December 3, 2026. Zone names can map to different physical locations across AWS accounts.

The networking deployment is complete. Confirm the eight existing resources, then generate and review the RDS plan using the real, locally configured `/32`:

```bash
terraform state list
terraform plan -out=rds.tfplan
terraform show -no-color rds.tfplan
git diff --check
```

The first approved RDS apply created four support/security resources and encountered a Free-plan backup-retention restriction. After the developer manually switched the account to Paid, a refreshed plan contained exactly **1 to add, 0 to change, 0 to destroy**. Its authorized apply created only `aws_db_instance.main`; the twelve existing resources were preserved. The final saved plan reports **No changes**, and all thirteen resources are in state. Both `rds.tfplan` and `networking.tfplan` are ignored by Git through `*.tfplan`. Saved plans can contain configuration and state values; keep them local and regenerate them after configuration or state changes.

The successful deployment verified authentication, the account against the VPC owner, `us-east-1`, project/environment tags, and current state. For a future deployment, regenerate and inspect a fresh plan; do not reuse the historical creation plan:

```bash
terraform plan -out=rds.tfplan
terraform show -no-color rds.tfplan
# Only for a separately authorized future change after its scope is verified:
terraform apply rds.tfplan
```

Stop if the plan introduces unexpected creates, modifications, replacements, or deletions. After a successful deployment, verify `available`, actual engine version, class, encryption, backups, parameter group, Security Group, and deletion protection using RDS read APIs and a TLS connection. Do not infer DB creation from outputs such as an identifier or port: Terraform can resolve those values before a DB exists.

## Network architecture

```mermaid
flowchart TB
  internet[Internet]
  developer[Developer public IPv4 /32]
  developer -->|TCP 3306 with verified TLS| internet
  subgraph vpc[hr-project-dev-vpc: 10.0.0.0/16]
    igw[hr-project-dev-igw]
    rt[hr-project-dev-public-rt: 0.0.0.0/0 to IGW]
    a[public-subnet-a: 10.0.1.0/24, us-east-1a]
    b[public-subnet-b: 10.0.2.0/24, us-east-1b]
    dbgroup[DB Subnet Group: subnets a and b]
    sg[RDS Security Group: developer /32 only]
    db[RDS MySQL 8.4.13: Single-AZ, encrypted gp3]
    a --- dbgroup
    b --- dbgroup
    dbgroup --- db
    igw --- sg
    sg --- db
    a --- rt
    b --- rt
    rt --- igw
  end
  igw --- internet
  db -. managed master password .-> secret[Secrets Manager: RDS-managed master secret]
```

| Resource | Count | Purpose |
| --- | --- | --- |
| `aws_vpc.main` | 1 | Isolated project network with default tenancy, DNS support, and DNS hostnames enabled. |
| `aws_subnet.public` | 2 | Development subnets across two Availability Zones; automatic public IPv4 assignment disabled. |
| `aws_internet_gateway.main` | 1 | Internet routing target attached to the project VPC. |
| `aws_route_table.public` | 1 | Shared routing table for the two public subnets. |
| `aws_route.public_internet` | 1 | IPv4 default route `0.0.0.0/0` to the Internet Gateway. |
| `aws_route_table_association.public` | 2 | Explicit association of each public subnet with the shared route table. |
| `aws_security_group.rds` | 1 | Deployed; restricts DB client access. |
| `aws_vpc_security_group_ingress_rule.mysql_client` | 1 | Deployed; authorized developer `/32`, TCP 3306 only. |
| `aws_db_subnet_group.main` | 1 | Deployed; uses the two existing public subnets. |
| `aws_db_parameter_group.mysql` | 1 | Deployed; `mysql8.4` with `require_secure_transport = 1`. |
| `aws_db_instance.main` | 1 | Deployed and available; MySQL 8.4.13, encrypted storage and seven-day backups. |

Names use `project_name` and `environment`: `hr-project-dev-vpc`, `hr-project-dev-public-subnet-a`, `hr-project-dev-public-subnet-b`, `hr-project-dev-igw`, and `hr-project-dev-public-rt`. Supported resources inherit the existing provider default tags. Resource references provide implicit dependencies; subnet and association instances use stable `for_each` keys `a` and `b`.

Only `10.0.1.0/24` and `10.0.2.0/24` are allocated within `10.0.0.0/16`. Leave the remaining address space available for expansion; for example, `10.0.101.0/24` and `10.0.102.0/24` can be used later for private subnets in the same two zones. These future subnets are not defined in this step.

## Outputs

| Output | Purpose |
| --- | --- |
| `vpc_id` | Project VPC ID. |
| `vpc_cidr_block` | VPC IPv4 CIDR block. |
| `public_subnet_ids` | Map of public subnet IDs keyed by `a` and `b`. |
| `public_route_table_id` | Shared public route table ID. |
| `internet_gateway_id` | Attached Internet Gateway ID. |
| `rds_identifier` | RDS DB instance identifier. |
| `rds_endpoint` | DNS endpoint including port. |
| `rds_address` | DNS hostname for TLS hostname validation. |
| `rds_port` | MySQL port, `3306`. |
| `rds_database_name` | Initial application database, `sistema_rrhh`. |
| `rds_security_group_id` | Restricted RDS Security Group ID. |
| `rds_master_secret_arn` | ARN only of the managed master secret. |

## Security and cost considerations

The subnets are public because their route table targets an Internet Gateway. `map_public_ip_on_launch = false` prevents automatic assignment of public IPv4 addresses on instance launch; it does not change the route table or make the subnets private. IPv4 internet connectivity still requires a public address and appropriate traffic controls.

These public subnets and public RDS accessibility are temporary for local development with fictitious data only. Later, move RDS to private subnets in two Availability Zones, disable public accessibility, and use controlled application connectivity. Network CIDR capacity is preserved for that change and later Fog or Serverless integrations; no such workloads are created now.

The new Security Group belongs to the existing VPC. Its only ingress rule allows TCP 3306 from `allowed_client_cidr`; rules use independent Terraform resources. No outbound rule is added; Security Groups are stateful, so responses to allowed client connections are permitted. TLS is enforced by MySQL, rather than by the Security Group. At Stage 1 no compute resources were defined. Stage 2 adds EC2 as described in deploy/ec2/README.md; no NAT Gateway or Load Balancer is used. No existing or default VPC resources are imported or modified.

The DB instance is now running and incurs On-Demand instance, storage, service-managed public IPv4, and Secrets Manager charges. The table below is an estimate, not a statement of actual billed usage. Subnet auto-assignment remains disabled; it does not suppress the service-managed public IPv4 address of a publicly accessible RDS instance.

## Additional developer public addresses

The current configuration intentionally accepts one address. To transfer access to another developer, replace `allowed_client_cidr` in ignored local tfvars with that developer's public IPv4 `/32`, then review and apply only the intended ingress-rule change after authorization. This replaces the previous client's access.

For simultaneous access by multiple developers, prepare a separately reviewed Terraform change using an ignored local map of `/32` addresses, with a separate `aws_vpc_security_group_ingress_rule` per client and stable keys. Keep all real addresses out of tracked files, require IPv4 `/32` validation for every value, and preserve the existing rule's state address or use an explicit move if restructuring it. Never widen access to a shared network or `0.0.0.0/0` as a shortcut. No additional client access was added in this task.

## RDS configuration

The deployed `hr-project-dev-db` uses MySQL `8.4.13`, class `db.t4g.micro`, username `dbadmin`, port `3306`, and the initial database `sistema_rrhh`. The application schema, migrations 001-008, generic catalog/company seeds, one fictitious functional administrator, one synthetic worker, and one manual attendance record have been initialized. Migration 009 has not been applied. AWS CLI verified MySQL `8.4.13`, `mysql8.4`, encrypted gp3 with a 20 GiB minimum, and the selected instance class in `us-east-1a` and `us-east-1b` on December 3, 2026:

```bash
aws rds describe-db-engine-versions --region us-east-1 \
  --engine mysql --engine-version 8.4.13
aws rds describe-orderable-db-instance-options --region us-east-1 \
  --engine mysql --engine-version 8.4.13 --db-instance-class db.t4g.micro
```

The DB Subnet Group uses both existing public subnets. This is a Single-AZ instance, with no standby; a two-zone subnet group does not enable Multi-AZ. Storage is encrypted gp3, provisioned at 20 GiB. `max_allocated_storage = 0` disables storage autoscaling. Backups are retained for seven days. Deletion protection is enabled and a final snapshot is mandatory. Automated backups are also retained on deletion (`delete_automated_backups = false`), subject to their retention period and storage charges.

The custom `mysql8.4` parameter group sets dynamic parameter `require_secure_transport = 1` with `apply_method = "immediate"`. Minor maintenance upgrades are enabled; major version upgrades are not. Enhanced Monitoring, Performance Insights, CloudWatch log exports, and RDS Proxy are not enabled. No additional provisioned IOPS or throughput is requested.

`manage_master_user_password = true` delegates password generation, storage, and rotation to RDS through Secrets Manager. AWS-managed encryption keys are used; no customer-managed KMS key is created. Terraform has no password variable, random password resource, secret-value resource, or secret-value data source. Only the secret ARN is output. The deploying identity will need RDS, EC2 networking, and the permissions required by the RDS/Secrets Manager integration; this step creates no IAM roles or policies.

## MySQL client connection with verified TLS

After an explicitly approved deployment, obtain the administrative credential through an authorized Secrets Manager workflow outside Terraform. Do not paste it into shell commands, source files, plans, logs, or this README. RDS rotates the managed credential, so do not assume a cached password remains current.

Download the official AWS CA bundle outside the repository and connect using the RDS DNS hostname, not its IP address:

```bash
mkdir -p "$HOME/.local/share/hr-project"
curl --fail --show-error --silent --location \
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
  --output "$HOME/.local/share/hr-project/global-bundle.pem"

mysql --host="$(terraform output -raw rds_address)" \
  --port=3306 --user=dbadmin --password \
  --ssl-mode=VERIFY_IDENTITY \
  --ssl-ca="$HOME/.local/share/hr-project/global-bundle.pem" \
  --database=sistema_rrhh
```

`--password` prompts interactively. `VERIFY_IDENTITY` validates the AWS certificate chain and endpoint hostname. After connecting, run `SHOW SESSION STATUS LIKE 'Ssl_cipher';` and confirm a non-empty cipher. Do not weaken certificate validation to work around connection errors; check the current public `/32`, endpoint, CA bundle, and credential instead. These commands are future instructions and are not executed during plan review.

## Express connection

`backend/src/config/db.js` now supports `DB_SSL_CA_PATH` for `DATABASE_URL` with `ssl=true`. It loads the PEM CA bundle and enables both `rejectUnauthorized` and `verifyIdentity`. The installed mysql2 `3.24.5` implementation was checked for these options. Existing local connections without `DATABASE_URL` retain their original behavior. No controllers, services, authentication rules, or Fog code were changed.

The local integration below is operational. Preserve these requirements for subsequent changes:

1. Create a dedicated application database user with only the privileges needed for `sistema_rrhh`; do not run the application as `dbadmin`.
2. Configure the RDS DNS hostname, port, database, and application credential using the backend's ignored local environment or an approved runtime secret mechanism. If retaining `DATABASE_URL`, percent-encode credential components and never log the URL.
3. Configure `mysql2/promise.createPool` with the AWS CA bundle, certificate rejection enabled, and hostname identity verification enabled. A `DATABASE_URL` alone does not configure trusted CA validation. Verify the installed mysql2 version's TLS options before changing code.
4. Reuse the pool and handle credential refresh and reconnection when credentials rotate. Access to Secrets Manager must use narrowly scoped permissions; cache responsibly rather than fetching a secret for every query.
5. Test TLS and basic connectivity before a separately approved SQL schema import. Migrate to private RDS connectivity before using real data or production workloads.

### Local backend and frontend environment

Keep all actual credentials in Git-ignored `backend/.env`, with file permissions `0600`. Configure these values after `rrhh_app` has been created; placeholders below are not usable credentials:

```dotenv
DATABASE_URL=mysql://rrhh_app:<URL_ENCODED_PASSWORD>@<RDS_DNS>:3306/sistema_rrhh?ssl=true
DB_SSL_CA_PATH=<ABSOLUTE_PATH_TO_AWS_CA_PEM>
DB_POOL_SIZE=3
PORT=3001
HOST=127.0.0.1
NODE_ENV=development
TZ=America/Lima
DEPLOY_MODE=cloud
FRONTEND_URL=http://localhost:3000
TRUST_PROXY=loopback
JWT_SECRET=<NEW_CRYPTOGRAPHIC_RANDOM_SECRET_AT_LEAST_32_CHARACTERS>
JWT_EXPIRES_IN=8h
ZK_IP=
```

Use `encodeURIComponent` separately for the username and password when constructing the URL. Generate the app password and JWT secret in memory and write them directly to the ignored backend configuration without printing them. Do not copy the MySQL administrative password there. `backend/.env` now contains the local application URL, AWS CA path, pool size 3, secure JWT secret, and synthetic functional administrator credential. It is ignored by Git with mode `0600`. The administrator credential for MySQL remains in Secrets Manager; it was not saved to this file. Local `STAGE1_ADMIN_USERNAME` and `STAGE1_ADMIN_PASSWORD` entries support the synthetic validation account; never print or commit their values.

Set `DEPLOY_MODE=cloud` only for the backend, through `backend/.env`. The backend server's existing guard then skips automatic biometric discovery and synchronization. Do not export this setting globally for Next.js: `next.config.mjs` disables its local `/api` rewrite when that environment variable is `cloud`. Keep the frontend in its default local mode, with `BACKEND_URL=http://127.0.0.1:3001` if an explicit override is needed. Do not call biometric discovery/sync endpoints.

Install and run from separate terminals using the existing scripts:

```bash
npm ci
npm --prefix backend ci
# Terminal 1, from the repository root:
npm run start:backend
# Terminal 2, from the repository root, without DEPLOY_MODE=cloud:
npm run dev
# Production compilation check:
npm run build
```

Validate `http://localhost:3001/api/health`, then `http://localhost:3000/api/health` through the proxy. Health alone does not query MySQL and cannot establish database connectivity. Confirm a successful DB connection and a non-empty TLS cipher separately before functional tests.

## Database initialization review

`database/schema.sql`, all nine actual migration files, the root README, backend configuration, and relevant SQL consumers were reviewed. The root README references obsolete migration filenames for 001-008; those commands must not be copied for this repository. No general initialization/bootstrap script exists; `backend/scripts/reset_password.js` only changes an existing functional user's password. Do not invoke the integration-test bootstrap as an initializer.

The base schema defines 19 tables and contains `DROP TABLE` operations. It has no functional administrator seed. Before importing it, establish a verified administrative TLS connection, confirm the RDS identifier/tags belong exclusively to this development project, list application schemas and tables, and prove the target is empty. Abort rather than overwrite any existing table or data. These checks passed before import: the instance belongs to this dev project, `sistema_rrhh` was its only application schema, and it contained zero tables. The schema and 001-008 were then imported without ignoring SQL errors. The database now contains preserved synthetic validation data; do not rerun the destructive base schema.

The reviewed order is schema, then 001 through 009, with explicit success and postcondition checks after each file. The base schema already includes attendance photo/GPS fields, audit/payment history, and `usuarios.trabajador_id`; these do not need additional migrations from the obsolete root README list. The actual 001-008 files provide changes not present in the base schema, mostly guarded through metadata checks. Do not use MySQL `--force` or execute all files blindly. MySQL DDL auto-commits, so a multi-file transaction does not provide rollback for the full initialization.

| File | Required effect / review finding | Execution status |
| --- | --- | --- |
| `schema.sql` | Base tables, primary/foreign keys and indexes; destructive reset statements require an empty target. | Applied and verified |
| `001_frecuencia_pago_y_periodos.sql` | Payment-frequency history, payment periods/indexes, amortization links; prerequisite for 004 and payroll services. | Applied and verified |
| `002_reloj_biometrico.sql` | Three biometric storage tables and attendance origin/mark columns/index. Storage only; no physical device connection. | Applied and verified |
| `003_catalogo_descuentos.sql` | Discount catalog and five generic concept seeds; does not create workers. | Applied and verified |
| `004_anulacion_pagos.sql` | Annulment fields and generated-column unique index; depends on 001 period columns. | Applied and verified |
| `005_catalogo_cargos.sql` | Job catalog populated from existing workers; empty on a new database. | Applied and verified |
| `006_usuarios_acceso.sql` | Password-change flag and nullable email; required by login/user-management services. | Applied and verified |
| `007_reloj_vinculado.sql` | Creates `biometrico_dispositivo`, the table actually used by the backend. | Applied and verified |
| `008_datos_empresa.sql` | Company table and generic `MI EMPRESA` seed. | Applied and verified |
| `009_locales_multitienda.sql` | Creates `locales` and adds local identifiers, but then alters nonexistent `dispositivos_vinculados`. | Blocked; file preserved unchanged at developer request |

The minimal proposed correction for 009 is to target `biometrico_dispositivo` in the column-existence query and `ALTER TABLE`, preserving the intended nullable `local_id` and index. The developer explicitly chose to leave 009 unchanged and defer complete initialization. No correction, partial execution, replacement table, or silent omission was applied. Even after the account upgrade, complete initialization remains blocked until an explicit decision resolves 009.

Static review found no runtime schema-changing statements in `backend/src`. Actual execution on MySQL 8.4.13 verified 28 tables, 28 primary keys and 19 foreign keys, required backend columns, the generated `pagos.periodo_vigente` column, its replacement unique index, and the biometric-attendance unique index. Superseded payment-period indexes were absent as expected. The five generic discount concepts and `MI EMPRESA` seed were verified. There is no `locales` table or `local_id` column because no part of 009 was executed. A local audit ledger in `.terraform/stage1-initialization.json` records successful files, SHA-256 hashes, timestamps and metadata checks; `.terraform/stage1-functional-results.json` records sanitized functional results. Both are Git-ignored and contain no credential values.

### Three separate kinds of users

- `dbadmin`: MySQL administrator, with its password managed by RDS/Secrets Manager; used only for provisioning, initialization, and account administration.
- `rrhh_app`: MySQL connection account for Express. Review showed runtime SQL needs only `SELECT`, `INSERT`, `UPDATE`, and `DELETE` on `sistema_rrhh` (including the INSERT/DELETE needed by `REPLACE`). Use `REQUIRE SSL`, no global privileges, no grant option, no user-management or schema-changing privileges. Generate its password securely and persist it only in ignored backend configuration after creation. This account was created and its schema-scoped grants and SSL requirement were verified. No schema-changing or administrative privileges were granted.
- Functional RRHH users: rows in `usuarios`, authenticated by the existing bcrypt/JWT logic. Create a fictitious administrator through a controlled bootstrap consistent with the existing bcrypt cost of 10; store only its hash in MySQL. Do not reuse published test-fixture credentials or MySQL credentials. A single fictitious administrative user was created with bcrypt cost 10 and a cryptographically random credential stored only in ignored local backend configuration. Published fixture credentials were not used.

## Verified execution results and remaining limitation

On December 3, 2026, AWS authentication matched the deployed project VPC account and the active branch was `feature/cloud-infrastructure`. The original RDS attempt had failed with `FreeTierRestrictionError` because the Free plan did not permit seven-day backups. The developer manually upgraded to Paid. The authorized retry used a freshly reviewed plan with exactly one DB creation and twelve no-ops, then completed successfully after 9m21s: **1 added, 0 changed, 0 destroyed**. No existing resources were recreated.

AWS and SQL checks confirmed `available`, MySQL `8.4.13`, `db.t4g.micro`, port `3306`, 20 GiB gp3, encryption, Single-AZ, seven-day backups, deletion protection, the correct Security Group/VPC/subnet group, the custom parameter group `in-sync`, and an active managed master secret. Enhanced Monitoring remains disabled (`MonitoringInterval = 0`). Administrative MySQL Client connections used `VERIFY_IDENTITY`, the official AWS CA and TLS 1.3. The master password was retrieved only into memory and passed through an inherited anonymous option-file pipe; it was never printed, placed in command arguments, or saved to disk. Server variable `require_secure_transport` was `1`.

The final `terraform plan -detailed-exitcode` returned **0 / No changes**. Code **0** means no changes; **2** means a successful plan with changes; **1** means an error. All thirteen resource instances are registered and the twelve pre-existing resources have no changes.

| Check | Verified result |
| --- | --- |
| Dependency installation | Previous successful frontend/backend `npm ci` results retained; no reinstallation during recovery. The historical Stage 1 lock correction was superseded in Stage 2: the unused optional serverless adapter is now removed without upgrading runtime packages. |
| Runtime | Node.js `26.12.1`, npm `11.20.0`, macOS ARM64. No runtime replacement was needed. |
| Frontend production build | Previous `npm run build` passed with Next.js `16.3.3`, including TypeScript/static generation. It was not repeated because frontend source did not change. |
| Frontend runtime | Existing `npm run dev` script served HTML with HTTP 200 on localhost:3000. This was an HTTP/API validation, not a manual browser walkthrough. |
| Backend runtime | Existing `npm run start:backend` script served localhost:3001, logged a successful RDS connection, and used `DEPLOY_MODE=cloud` to skip automatic biometric synchronization. |
| Health and proxy | HTTP 200 and `status=ok` from Express directly and through the Next.js `/api/health` proxy. Health alone was not treated as a DB test. |
| Application TLS | `rrhh_app` connected to RDS with certificate-chain and hostname validation, TLS 1.3 and `require_secure_transport=1`. |
| Login and identity | Successful login with the fictitious functional administrator through localhost:3000/api, then authenticated identity read from RDS. JWT retained only in process memory during checks. |
| Worker list/create/read | Initially empty; created one synthetic worker (`SYNTH001`, no personal/biometric data) through the original employee API, then read it back. |
| Manual attendance | Created and read one fictitious record for December 2, 2026, 09:00-17:00: 480 minutes, origin `MANUAL`. |
| Payroll preview | Original API calculated net 80.00 at a synthetic hourly rate of 10.00. No payment confirmation was called; `pagos` remains empty. |
| Persistence | Stopped only the verified project Express process, restarted it with the same configuration, logged in again, and verified the worker and attendance via API and direct RDS queries. |
| SQL and migrations | Base schema and 001-008 applied and metadata verified. 009 remains unchanged and unapplied. |
| Biometric integration | Preserved existing ZKTeco code. No device discovery, physical connection, simulator, photo, fingerprint or facial descriptor was used. Biometric marks/device tables remain empty. |
| Existing integration tests | Never run against RDS; the helper can reconstruct a schema while DATABASE_URL overrides DB_NAME. Future destructive tests require a fully isolated test database. |
| Git and Terraform checks | fmt check, validate and git diff check passed. State, tfvars, plans, real environment files and local audit artifacts remain ignored. |

Only one synthetic worker, one attendance row and one fictitious functional administrator were created. No payments or biometric records were created. Both local application processes were left running. Normal local fixtures are preserved for review; they were not deleted after validation.

The remaining limitation is migration 009. The developer has not authorized editing it. Its invalid target must be corrected and the approved file then applied and verified before the full migration set can be declared complete. The diff below is a proposal only, not an applied patch. It changes only the mistaken table reference and its explanatory comment, retaining the nullable column and existing index name. Migration 009 introduces no foreign keys; none are proposed. The referenced `biometrico_dispositivo` table already exists with primary key `id` and is used by existing backend queries. The backend still handles one linked device (`id = 1`); adding a nullable local identifier would not implement multi-device behavior. No existing runtime query depends on the pending `local_id` fields.

```diff
--- a/database/migrations/009_locales_multitienda.sql
+++ b/database/migrations/009_locales_multitienda.sql
@@ -32,10 +32,10 @@
   'SELECT 1');
 PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

--- Columna local_id en dispositivos_vinculados (cada reloj pertenece a un local)
+-- Optional local identifier on the device table used by the existing backend.
 SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
-  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dispositivos_vinculados' AND COLUMN_NAME = 'local_id');
+  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biometrico_dispositivo' AND COLUMN_NAME = 'local_id');
 SET @sql = IF(@col_exists = 0,
-  'ALTER TABLE dispositivos_vinculados ADD COLUMN local_id INT NULL, ADD INDEX idx_dispositivos_local (local_id)',
+  'ALTER TABLE biometrico_dispositivo ADD COLUMN local_id INT NULL, ADD INDEX idx_dispositivos_local (local_id)',
   'SELECT 1');
 PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
```

After explicit approval of this correction, apply only the corrected 009 (without reimporting schema.sql or rerunning 001-008), then verify `locales`, all three nullable `local_id` columns, their indexes, and preservation of existing rows, primary/foreign keys and functional behavior. Do not mark 009 successful before those checks. Full Stage 1 sign-off remains pending this decision.

Whether biometric events will originate from physical ZKTeco devices or a synthetic software simulator remains undecided. That decision belongs to the Fog stage. Neither approach was assumed or implemented here, and no Fog code was changed. RDS public access remains temporary and must become private when the backend is deployed in AWS. No Stage 2 work was started.

## Monthly cost estimate

Estimate dated December 3, 2026, for `us-east-1`, USD, 730 running hours/month, Single-AZ On-Demand, one public IPv4 address, 20 GiB gp3, and one managed secret. No taxes, Free Tier credits, discounts, extra backup storage, surplus CPU credits, or data transfer are included in the base total.

| Component | Official unit rate | Estimated monthly cost |
| --- | --- | --- |
| `db.t4g.micro` MySQL Single-AZ | $0.016/hour | $11.68 |
| 20 GiB gp3 | $0.115/GB-month | $2.30 |
| One public IPv4 address | $0.005/hour | $3.65 |
| One Secrets Manager secret | $0.40/secret-month | $0.40 |
| **Base total** | | **$18.03** |
| Additional chargeable backup storage | $0.095/GB-month | $0.095 times excess GB-month |
| Secrets Manager API requests | $0.05/10,000 requests | Usage-dependent |

Instance, gp3, and backup rates were queried from the official AWS Price List API (`aws pricing get-products`, service `AmazonRDS`, location `US East (N. Virginia)`, database engine `MySQL`, operation `CreateDBInstance:0002`). Product usage types: `InstanceUsage:db.t4g.micro`, `RDS:GP3-Storage`, and `RDS:ChargedBackupUsage`. IPv4 and secret rates come from the official pricing links below.

While the database is active, RDS provides a regional backup storage allowance up to the total provisioned database storage, subject to AWS pricing terms. Seven days of retention does not guarantee zero excess storage charges. Final snapshots, manual snapshots, and retained automated backups can incur charges after deletion. Burstable T4g instances run in Unlimited mode; surplus CPU credits cost $0.075/vCPU-hour. Avoid sustained high CPU utilization on this class. Internet data transfer and future services are additional. Recheck rates before deployment.

## Future stop and deletion procedure

These are operational instructions only; this task performs no stop, modification, apply, or deletion.

For a temporary pause after deployment and authorization:

```bash
aws rds stop-db-instance --region us-east-1 \
  --db-instance-identifier hr-project-dev-db
```

RDS automatically restarts a stopped instance after at most seven consecutive days. Stopping removes instance-hour charges, but storage, backup, Secrets Manager, and the public IPv4 address can continue to incur charges. Stop the application first; restarting can take time. Resume through `aws rds start-db-instance` after authorization. Stopping does not delete infrastructure or provide a permanent shutdown mechanism.

For permanent retirement, obtain explicit approval before any change:

1. Stop application writes and ensure RDS is available (start it first if stopped). Verify backup/restore requirements, account, Region, DB identifier, and the encryption key required for restoring snapshots. Keep local Terraform state protected.
2. Choose a new, valid, unique final snapshot identifier, such as `hr-project-dev-db-final-20261203-01`. The default is valid but cannot be reused if that snapshot already exists. Set `rds_final_snapshot_identifier` in local tfvars, keep `skip_final_snapshot = false`, and review the retained automated backup costs.
3. Set `rds_deletion_protection = false` locally, generate a fresh plan, and obtain approval to apply only that intended configuration change. Confirm AWS reports deletion protection disabled. Do not disable it outside Terraform and leave configuration inconsistent.
4. Prepare a separate removal change for the DB and its outputs first, preserving the desired snapshot settings in state. Review a fresh plan containing only the intended RDS deletion, with all eight network resources unchanged. Obtain explicit deletion approval before executing it. Do not destroy the whole Terraform stack to remove only the database.
5. Wait for deletion and confirm the final snapshot is `available`, encrypted, and retained before removing the DB Subnet Group, parameter group, ingress rule, and Security Group through a separately reviewed plan. The snapshot is outside this Terraform resource's lifecycle and persists after DB deletion.
6. RDS deletes its managed master secret when it deletes the DB instance. A restored instance needs a new managed credential configuration. Inventory retained automated backups and manual/final snapshots; delete them only after separate approval and the agreed retention period. Remove networking only in a later, explicitly approved teardown after all dependents are gone.

Do not set `skip_final_snapshot = true` to bypass a snapshot-name collision. Do not use a stale saved plan for stop, retirement, or deployment.

## Current infrastructure scope

All thirteen Terraform resources are deployed: eight network resources, four RDS support/security resources and one DB instance. RDS manages its master secret automatically in Secrets Manager; Terraform outputs only its ARN. Seven RDS outputs are available. No secret-value data sources, external modules, or remote backend are defined. The provider version remains locked to `6.75.0`.

RDS deployment and the core application validation are complete. Migration 009 and full migration sign-off remain pending explicit approval of the proposed correction. Do not run `terraform destroy` or begin the Fog/Serverless stage.

## References

- [AWS provider configuration and authentication](https://registry.terraform.io/providers/hashicorp/aws/latest/docs)
- [Terraform dependency lock file](https://developer.hashicorp.com/terraform/language/files/dependency-lock)
- [AWS CLI identity verification](https://docs.aws.amazon.com/cli/latest/reference/sts/get-caller-identity.html)
- [VPC Internet Gateway routing and public subnets](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)
- [Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)
- [Amazon RDS MySQL pricing](https://aws.amazon.com/rds/mysql/pricing/)
- [AWS Secrets Manager pricing](https://aws.amazon.com/secrets-manager/pricing/)
- [AWS Pricing Calculator](https://calculator.aws/)
- [RDS requiring TLS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/mysql-ssl-connections.require-ssl.html)
- [MySQL client certificate and hostname verification](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_ConnectToInstanceSSL.CLI.html)
- [RDS-managed secrets](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-secrets-manager.html)
- [Stopping RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_StopInstance.html)
- [Deleting RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_DeleteInstance.html)
- [RDS Free and Paid account plans](https://aws.amazon.com/rds/free/)
- [mysql2 TLS configuration](https://sidorares.github.io/node-mysql2/docs/documentation/ssl)

## Etapa 2 — EC2 backend

La ampliación agrega EC2 ARM64, SG sin ingress, regla SG-a-SG hacia RDS,
rol/perfil SSM, secreto vacío y bucket privado para artefactos. No crea otra VPC,
RDS ni State. Procedimiento actualizado: [deploy/ec2/README.md](../../deploy/ec2/README.md).
La migración 009 sigue pendiente; no ejecutar importaciones ni migraciones sobre
RDS como parte de este despliegue. El frontend continúa local hasta la Etapa 3.


## Etapa 3 — frontend y HTTPS

`frontend.tf` añade una Elastic IP y su asociación a la EC2 existente, más reglas
80/443. No abre 22/3000/3001/8080 ni cambia RDS. IAM permite leer además
`frontend/*` del bucket privado existente; su lifecycle abarca ambos tipos de
artefactos. Outputs: `app_elastic_ip` y `app_public_url`.

Apply verificado: 4 adiciones, 2 actualizaciones, cero eliminaciones/reemplazos.
Total: 33 recursos administrados; plan posterior sin cambios. Incremento base
estimado USD 0/mes al sustituir una IPv4 facturable por otra. Certificado IP y
renovación se gestionan en EC2; ninguna clave privada entra al State.
Ver [procedimiento](../../deploy/ec2/README.md#etapa-3--frontend-y-https).
