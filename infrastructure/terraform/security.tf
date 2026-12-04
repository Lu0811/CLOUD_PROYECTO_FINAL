resource "aws_security_group" "rds" {
  name        = "${local.name_prefix}-rds-sg"
  description = "Allow MySQL over TLS from the developer public IPv4 address."
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${local.name_prefix}-rds-sg"
  }
}

resource "aws_vpc_security_group_ingress_rule" "mysql_client" {
  security_group_id = aws_security_group.rds.id
  description       = "MySQL access from the developer public IPv4 address."
  cidr_ipv4         = var.allowed_client_cidr
  from_port         = 3306
  to_port           = 3306
  ip_protocol       = "tcp"
}
