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
