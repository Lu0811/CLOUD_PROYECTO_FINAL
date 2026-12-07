variable "containers_cloudfront" {
  type    = bool
  default = true
}
locals {
  containers_edge          = local.containers_prepare && var.containers_cloudfront
  containers_public_origin = var.containers_cloudfront ? try("https://${aws_cloudfront_distribution.containers[0].domain_name}", "") : var.containers_origin
}
data "aws_ec2_managed_prefix_list" "cloudfront" {
  count = local.containers_edge ? 1 : 0
  name  = "com.amazonaws.global.cloudfront.origin-facing"
}
resource "aws_vpc_security_group_ingress_rule" "containers_edge" {
  count             = local.containers_edge ? 1 : 0
  security_group_id = aws_security_group.containers_alb[0].id
  prefix_list_id    = data.aws_ec2_managed_prefix_list.cloudfront[0].id
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
}
resource "aws_cloudfront_vpc_origin" "containers" {
  count = local.containers_edge ? 1 : 0
  vpc_origin_endpoint_config {
    name                   = "${local.name_prefix}-alb"
    arn                    = aws_lb.containers[0].arn
    http_port              = 80
    https_port             = 443
    origin_protocol_policy = "http-only"
    origin_ssl_protocols {
      items    = ["TLSv1.2"]
      quantity = 1
    }
  }
  depends_on = [aws_vpc_security_group_ingress_rule.containers_edge, aws_lb_listener.containers_http]
}
resource "aws_cloudfront_origin_request_policy" "containers" {
  count = local.containers_edge ? 1 : 0
  name  = "${local.name_prefix}-all-viewer-proto"
  cookies_config { cookie_behavior = "all" }
  query_strings_config { query_string_behavior = "all" }
  headers_config {
    header_behavior = "allViewerAndWhitelistCloudFront"
    headers { items = ["CloudFront-Forwarded-Proto"] }
  }
}
resource "aws_cloudfront_distribution" "containers" {
  count       = local.containers_edge ? 1 : 0
  enabled     = true
  price_class = "PriceClass_100"
  origin {
    domain_name = aws_lb.containers[0].dns_name
    origin_id   = "private-alb"
    vpc_origin_config { vpc_origin_id = aws_cloudfront_vpc_origin.containers[0].id }
  }
  default_cache_behavior {
    target_origin_id         = "private-alb"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
    origin_request_policy_id = aws_cloudfront_origin_request_policy.containers[0].id
    compress                 = true
  }
  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }
  viewer_certificate { cloudfront_default_certificate = true }
  dynamic "custom_error_response" {
    for_each = toset([400, 403, 404, 405, 414, 416, 500, 501, 502, 503, 504])
    content {
      error_code            = custom_error_response.value
      error_caching_min_ttl = 0
    }
  }
}
resource "aws_lb_listener_rule" "containers_edge_api" {
  count        = local.containers_edge ? 1 : 0
  listener_arn = aws_lb_listener.containers_http[0].arn
  priority     = 10
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.containers["backend"].arn
  }
  condition {
    path_pattern {
      values = ["/api", "/api/*"]
    }
  }
}
output "containers_cloudfront_url" { value = local.containers_public_origin }
