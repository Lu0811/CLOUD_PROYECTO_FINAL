variable "containers_domain" {
  description = "Confirmed application FQDN under DNS control; null leaves HTTPS and ECS activation pending."
  type        = string
  default     = null
  validation {
    condition     = var.containers_domain == null ? true : can(regex("^[a-z0-9][a-z0-9.-]+\\.[a-z]{2,}$", var.containers_domain))
    error_message = "Provide a confirmed lowercase FQDN, without protocol or path."
  }
}
variable "containers_zone_id" {
  description = "Existing public Route 53 zone covering containers_domain. Import externally created zones before managing them."
  type        = string
  default     = null
}
variable "containers_create_zone" {
  description = "Create a public hosted zone only after domain selection and explicit plan approval; registrar delegation is required."
  type        = bool
  default     = false
}
variable "containers_zone_name" {
  description = "Registered domain or delegated subdomain used for the optional new public hosted zone."
  type        = string
  default     = null
}
locals {
  containers_managed_https = local.containers_prepare && var.containers_domain != null && var.containers_certificate_arn == null
  containers_https_enabled = var.containers_certificate_arn != null || var.containers_domain != null
  containers_dns_zone      = var.containers_create_zone ? try(aws_route53_zone.containers[0].zone_id, null) : var.containers_zone_id
  containers_tls_arn       = var.containers_certificate_arn != null ? var.containers_certificate_arn : try(aws_acm_certificate_validation.containers[0].certificate_arn, null)
}
resource "aws_route53_zone" "containers" {
  count = local.containers_managed_https && var.containers_create_zone ? 1 : 0
  name  = var.containers_zone_name
  lifecycle {
    precondition {
      condition     = var.containers_zone_name != null && var.containers_zone_id == null
      error_message = "New zone requires a confirmed zone name and no existing zone ID."
    }
  }
}
resource "aws_acm_certificate" "containers" {
  count             = local.containers_managed_https ? 1 : 0
  domain_name       = var.containers_domain
  validation_method = "DNS"
  lifecycle {
    create_before_destroy = true
    precondition {
      condition     = var.containers_create_zone || var.containers_zone_id != null
      error_message = "ACM DNS validation requires an existing public Route 53 zone or explicitly selected new zone."
    }
  }
}
resource "aws_route53_record" "containers_validation" {
  for_each = { for option in(local.containers_managed_https ? aws_acm_certificate.containers[0].domain_validation_options : []) : option.domain_name => option }
  zone_id  = local.containers_dns_zone
  name     = each.value.resource_record_name
  type     = each.value.resource_record_type
  records  = [each.value.resource_record_value]
  ttl      = 60
}
resource "aws_acm_certificate_validation" "containers" {
  count                   = local.containers_managed_https ? 1 : 0
  certificate_arn         = aws_acm_certificate.containers[0].arn
  validation_record_fqdns = [for record in aws_route53_record.containers_validation : record.fqdn]
}
resource "aws_route53_record" "containers_alias" {
  count   = local.containers_prepare && var.containers_domain != null && (var.containers_create_zone || var.containers_zone_id != null) ? 1 : 0
  zone_id = local.containers_dns_zone
  name    = var.containers_domain
  type    = "A"
  alias {
    name                   = aws_lb.containers[0].dns_name
    zone_id                = aws_lb.containers[0].zone_id
    evaluate_target_health = true
  }
}
output "containers_zone_name_servers" {
  value = try(aws_route53_zone.containers[0].name_servers, null)
}
output "containers_tls_certificate_arn" {
  value = local.containers_tls_arn
}
