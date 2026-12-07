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

resource "aws_security_group" "app" {
  name        = "${local.name_prefix}-app-sg"
  description = "No inbound access; administration and API access through SSM."
  vpc_id      = aws_vpc.main.id
  tags        = { Name = "${local.name_prefix}-app-sg" }
}

resource "aws_vpc_security_group_egress_rule" "app_https" {
  security_group_id = aws_security_group.app.id
  description       = "SSM, Secrets Manager, S3 and package repositories over TLS."
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "app_mysql" {
  security_group_id            = aws_security_group.app.id
  referenced_security_group_id = aws_security_group.rds.id
  from_port                    = 3306
  to_port                      = 3306
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "mysql_app" {
  security_group_id            = aws_security_group.rds.id
  description                  = "MySQL TLS from the EC2 application only."
  referenced_security_group_id = aws_security_group.app.id
  from_port                    = 3306
  to_port                      = 3306
  ip_protocol                  = "tcp"
}
