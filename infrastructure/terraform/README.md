# Terraform Infrastructure

This directory contains the Terraform configuration for the HR system's AWS infrastructure.

The current scope is **Stage 1 - Database Infrastructure: Base networking, plan review only**. No resources have been deployed by this step.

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

CIDR variables validate IPv4 syntax. Both maps must have exactly keys `a` and `b`, with distinct CIDRs and different, non-empty zone names. When overriding defaults, ensure the subnets do not overlap and are contained in the VPC, and verify that both zones belong to the selected Region and are available to the account.

`terraform.tfvars.example` contains only non-sensitive example values and can be versioned in Git. Terraform does not load the `.example` file automatically. Defaults are sufficient for this stage; optionally copy the example to the Git-ignored `terraform.tfvars` file for local overrides:

```bash
cp terraform.tfvars.example terraform.tfvars
```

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

Generate and review the networking plan:

```bash
terraform plan -out=networking.tfplan
terraform show -no-color networking.tfplan
```

With an empty local state and the default inputs, the expected result is **8 to add, 0 to change, 0 to destroy**. Review any unexpected actions before proceeding. `networking.tfplan` is ignored by Git through `*.tfplan`. Saved plans can contain configuration and state values; keep them local and regenerate them after configuration changes. Stop after plan review; deployment requires explicit authorization.

## Network architecture

```mermaid
flowchart TB
  internet[Internet]
  subgraph vpc[hr-project-dev-vpc: 10.0.0.0/16]
    igw[hr-project-dev-igw]
    rt[hr-project-dev-public-rt: 0.0.0.0/0 to IGW]
    a[public-subnet-a: 10.0.1.0/24, us-east-1a]
    b[public-subnet-b: 10.0.2.0/24, us-east-1b]
    a --- rt
    b --- rt
    rt --- igw
  end
  igw --- internet
```

| Resource | Count | Purpose |
| --- | --- | --- |
| `aws_vpc.main` | 1 | Isolated project network with default tenancy, DNS support, and DNS hostnames enabled. |
| `aws_subnet.public` | 2 | Development subnets across two Availability Zones; automatic public IPv4 assignment disabled. |
| `aws_internet_gateway.main` | 1 | Internet routing target attached to the project VPC. |
| `aws_route_table.public` | 1 | Shared routing table for the two public subnets. |
| `aws_route.public_internet` | 1 | IPv4 default route `0.0.0.0/0` to the Internet Gateway. |
| `aws_route_table_association.public` | 2 | Explicit association of each public subnet with the shared route table. |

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

## Security and cost considerations

The subnets are public because their route table targets an Internet Gateway. `map_public_ip_on_launch = false` prevents automatic assignment of public IPv4 addresses on instance launch; it does not change the route table or make the subnets private. IPv4 internet connectivity still requires a public address and appropriate traffic controls.

These public subnets are intended initially for development. A later RDS MySQL deployment for `sistema_rrhh` will move to private subnets in two Availability Zones with public accessibility disabled and controlled connectivity from application workloads. Network CIDR capacity is preserved for that change and later Fog or Serverless integrations; no such workloads are created now.

No RDS instance, security group resource, NAT Gateway, Elastic IP, EC2 instance, Lambda, Fargate service, or Load Balancer is defined. No existing or default VPC resources are imported or modified. AWS creates default components for a new VPC as part of VPC creation; this configuration does not manage those components separately.

The VPC, subnets, route tables, and Internet Gateway do not have hourly infrastructure charges. Future public IPv4 addresses, data transfer, NAT Gateways, databases, and compute can incur charges. Omitting NAT Gateways and public IPv4 allocations keeps this base network economical; review pricing when adding workloads. Generating a Terraform plan does not deploy billable resources.

## Current infrastructure scope

Terraform requirements, the AWS provider, six input variables, default tags, eight network resources, and five outputs are configured. No data sources, external modules, or remote backend are defined. `security.tf` and `rds.tf` remain empty. The provider version remains locked to `6.75.0`.

The later goal of this stage is to provision Amazon RDS for MySQL for the `sistema_rrhh` database and connect the existing backend from local development using `DATABASE_URL`, without changing business rules. Deployment, security, and RDS configuration require further instructions. Do not run `terraform apply` or `terraform destroy` in the current scope.

## References

- [AWS provider configuration and authentication](https://registry.terraform.io/providers/hashicorp/aws/latest/docs)
- [Terraform dependency lock file](https://developer.hashicorp.com/terraform/language/files/dependency-lock)
- [AWS CLI identity verification](https://docs.aws.amazon.com/cli/latest/reference/sts/get-caller-identity.html)
- [VPC Internet Gateway routing and public subnets](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)
- [Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)
