variable "ec2_retirement_phase" {
  description = "running preserves rollback; stopped adds reversible power-state control; retired removes only EC2-exclusive resources after separate approval."
  type        = string
  default     = "running"
  validation {
    condition     = contains(["running", "stopped", "resume", "retired"], var.ec2_retirement_phase)
    error_message = "Use running, stopped, resume or retired."
  }
}
locals {
  ec2_present = var.ec2_retirement_phase != "retired"
}
resource "aws_ec2_instance_state" "app" {
  count       = contains(["stopped", "resume"], var.ec2_retirement_phase) ? 1 : 0
  instance_id = aws_instance.app[0].id
  state       = var.ec2_retirement_phase == "stopped" ? "stopped" : "running"
}

moved {
  from = aws_instance.app
  to   = aws_instance.app[0]
}

moved {
  from = aws_eip.app
  to   = aws_eip.app[0]
}

moved {
  from = aws_eip_association.app
  to   = aws_eip_association.app[0]
}

moved {
  from = aws_security_group.app
  to   = aws_security_group.app[0]
}

moved {
  from = aws_vpc_security_group_egress_rule.app_https
  to   = aws_vpc_security_group_egress_rule.app_https[0]
}

moved {
  from = aws_vpc_security_group_egress_rule.app_mysql
  to   = aws_vpc_security_group_egress_rule.app_mysql[0]
}

moved {
  from = aws_vpc_security_group_ingress_rule.mysql_app
  to   = aws_vpc_security_group_ingress_rule.mysql_app[0]
}

moved {
  from = aws_vpc_security_group_ingress_rule.app_https
  to   = aws_vpc_security_group_ingress_rule.app_https[0]
}

moved {
  from = aws_vpc_security_group_ingress_rule.app_acme
  to   = aws_vpc_security_group_ingress_rule.app_acme[0]
}

moved {
  from = aws_vpc_security_group_ingress_rule.fog_secrets_app
  to   = aws_vpc_security_group_ingress_rule.fog_secrets_app[0]
}

moved {
  from = aws_iam_role.app
  to   = aws_iam_role.app[0]
}

moved {
  from = aws_iam_role_policy.backend
  to   = aws_iam_role_policy.backend[0]
}

moved {
  from = aws_iam_role_policy_attachment.ssm
  to   = aws_iam_role_policy_attachment.ssm[0]
}

moved {
  from = aws_iam_instance_profile.app
  to   = aws_iam_instance_profile.app[0]
}

moved {
  from = aws_iam_role_policy.fog_backend_queue_metrics
  to   = aws_iam_role_policy.fog_backend_queue_metrics[0]
}
