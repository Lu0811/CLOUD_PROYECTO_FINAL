# Terraform Infrastructure

This directory contains the base Terraform configuration for the HR system's AWS infrastructure.

The current scope is **Stage 1 - Database Infrastructure, Steps 4.2-4.5: Base Terraform configuration**.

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

`terraform.tfvars.example` contains only these non-sensitive example values and can be versioned in Git. Terraform does not load the `.example` file automatically. Defaults are sufficient for this stage; optionally copy the example to the Git-ignored `terraform.tfvars` file for local overrides:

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

After `aws sts get-caller-identity` succeeds, run:

```bash
terraform plan
```

The expected result is `No changes.` with zero resources to create, modify, or delete.

## Current infrastructure scope

Only Terraform requirements, the AWS provider, three input variables, and default tags are configured. No resources, data sources, modules, or remote backend are defined. `networking.tf`, `security.tf`, `rds.tf`, and `outputs.tf` remain empty.

The later goal of this stage is to provision Amazon RDS for MySQL for the `sistema_rrhh` database and connect the existing backend from local development using `DATABASE_URL`, without changing business rules. Networking, security, and RDS configuration require further instructions. Do not run `terraform apply` or `terraform destroy` in the current scope.

## References

- [AWS provider configuration and authentication](https://registry.terraform.io/providers/hashicorp/aws/latest/docs)
- [Terraform dependency lock file](https://developer.hashicorp.com/terraform/language/files/dependency-lock)
- [AWS CLI identity verification](https://docs.aws.amazon.com/cli/latest/reference/sts/get-caller-identity.html)
