variable "aws_region" {
  description = "AWS Region where the infrastructure will be managed."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Project name used to identify and tag AWS resources."
  type        = string
  default     = "hr-project"
}

variable "environment" {
  description = "Deployment environment used to tag AWS resources."
  type        = string
  default     = "dev"
}

variable "vpc_cidr" {
  description = "IPv4 CIDR block for the VPC, including space for future private subnets."
  type        = string
  default     = "10.0.0.0/16"

  validation {
    condition     = can(cidrnetmask(var.vpc_cidr))
    error_message = "The VPC CIDR must be a valid IPv4 CIDR block."
  }
}

variable "public_subnet_cidrs" {
  description = "Two distinct public subnet IPv4 CIDR blocks, keyed by stable identifiers a and b."
  type        = map(string)
  default = {
    a = "10.0.1.0/24"
    b = "10.0.2.0/24"
  }

  validation {
    condition = (
      length(var.public_subnet_cidrs) == 2 &&
      alltrue([for key in keys(var.public_subnet_cidrs) : contains(["a", "b"], key)]) &&
      length(distinct(values(var.public_subnet_cidrs))) == 2 &&
      alltrue([for cidr in values(var.public_subnet_cidrs) : can(cidrnetmask(cidr))])
    )
    error_message = "Public subnet CIDRs must contain exactly keys a and b with two distinct, valid IPv4 CIDR blocks."
  }
}

variable "availability_zones" {
  description = "Two different Availability Zones in the selected AWS Region, keyed by a and b."
  type        = map(string)
  default = {
    a = "us-east-1a"
    b = "us-east-1b"
  }

  validation {
    condition = (
      length(var.availability_zones) == 2 &&
      alltrue([for key in keys(var.availability_zones) : contains(["a", "b"], key)]) &&
      length(distinct(values(var.availability_zones))) == 2 &&
      alltrue([for zone in values(var.availability_zones) : length(trimspace(zone)) > 0])
    )
    error_message = "Availability Zones must contain exactly keys a and b with two different, non-empty zone names."
  }
}

variable "allowed_client_cidr" {
  description = "Developer's public IPv4 address as a /32 CIDR. Set only in an ignored local variable file."
  type        = string
  sensitive   = true
  nullable    = false

  validation {
    condition = (
      can(cidrnetmask(var.allowed_client_cidr)) &&
      can(regex("/32$", var.allowed_client_cidr)) &&
      var.allowed_client_cidr != "0.0.0.0/32"
    )
    error_message = "Provide a single public IPv4 address with a /32 prefix; unrestricted CIDRs are not allowed."
  }
}

variable "rds_engine_version" {
  description = "RDS MySQL 8.4 version verified as orderable for the selected instance class and Region."
  type        = string
  default     = "8.4.13"

  validation {
    condition     = can(regex("^8\\.4\\.[0-9]+$", var.rds_engine_version))
    error_message = "Use a supported MySQL 8.4 patch version."
  }
}

variable "rds_instance_class" {
  description = "RDS instance class for the development database."
  type        = string
  default     = "db.t4g.micro"
}

variable "rds_allocated_storage" {
  description = "Provisioned gp3 storage in GiB; storage autoscaling is disabled."
  type        = number
  default     = 20

  validation {
    condition     = var.rds_allocated_storage >= 20 && floor(var.rds_allocated_storage) == var.rds_allocated_storage
    error_message = "Allocated storage must be an integer of at least 20 GiB."
  }
}

variable "rds_database_name" {
  description = "Initial MySQL database name used by the HR application."
  type        = string
  default     = "sistema_rrhh"
}

variable "rds_master_username" {
  description = "Administrative username; its password is generated and managed by RDS in Secrets Manager."
  type        = string
  default     = "dbadmin"
}

variable "rds_deletion_protection" {
  description = "Protect the database from deletion; disable only through an explicitly approved retirement plan."
  type        = bool
  default     = true
}

variable "rds_final_snapshot_identifier" {
  description = "Unique final snapshot name; null uses the project and environment prefix followed by db-final."
  type        = string
  default     = null

  validation {
    condition = var.rds_final_snapshot_identifier == null ? true : (
      can(regex("^[a-zA-Z][a-zA-Z0-9-]{0,254}$", var.rds_final_snapshot_identifier)) &&
      !can(regex("--|-$", var.rds_final_snapshot_identifier))
    )
    error_message = "Use 1-255 letters, digits or hyphens, beginning with a letter, without consecutive or trailing hyphens."
  }
}
