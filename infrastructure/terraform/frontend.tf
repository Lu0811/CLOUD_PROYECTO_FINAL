# Replaces the dynamic public IPv4 on the existing primary ENI; no EC2 replacement.
resource "aws_eip" "app" {
  domain = "vpc"
  tags   = { Name = "${local.name_prefix}-app" }
}

resource "aws_eip_association" "app" {
  allocation_id = aws_eip.app.id
  instance_id   = aws_instance.app.id
}

resource "aws_vpc_security_group_ingress_rule" "app_https" {
  security_group_id = aws_security_group.app.id
  description       = "Public HTTPS; application upstreams remain loopback only."
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "app_acme" {
  security_group_id = aws_security_group.app.id
  description       = "HTTP ACME challenge and redirect only; no plaintext application."
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"
}
