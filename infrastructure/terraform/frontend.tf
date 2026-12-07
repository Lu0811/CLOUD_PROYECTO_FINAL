# Replaces the dynamic public IPv4 on the existing primary ENI; no EC2 replacement.
resource "aws_eip" "app" {
  count  = local.ec2_present ? 1 : 0
  domain = "vpc"
  tags   = { Name = "${local.name_prefix}-app" }
}

resource "aws_eip_association" "app" {
  count         = local.ec2_present ? 1 : 0
  allocation_id = aws_eip.app[0].id
  instance_id   = aws_instance.app[0].id
}

resource "aws_vpc_security_group_ingress_rule" "app_https" {
  count             = local.ec2_present ? 1 : 0
  security_group_id = aws_security_group.app[0].id
  description       = "Public HTTPS; application upstreams remain loopback only."
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "app_acme" {
  count             = local.ec2_present ? 1 : 0
  security_group_id = aws_security_group.app[0].id
  description       = "HTTP ACME challenge and redirect only; no plaintext application."
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"
}
