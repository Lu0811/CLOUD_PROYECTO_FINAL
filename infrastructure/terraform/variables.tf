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
