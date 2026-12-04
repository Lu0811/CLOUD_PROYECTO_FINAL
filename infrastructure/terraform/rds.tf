resource "aws_db_subnet_group" "main" {
  name        = "${local.name_prefix}-db-subnets"
  description = "Development RDS subnet group across two Availability Zones."
  subnet_ids  = [for subnet in aws_subnet.public : subnet.id]

  tags = {
    Name = "${local.name_prefix}-db-subnets"
  }
}

resource "aws_db_parameter_group" "mysql" {
  name        = "${local.name_prefix}-mysql84"
  family      = "mysql8.4"
  description = "Require TLS for all MySQL client connections."

  parameter {
    name         = "require_secure_transport"
    value        = "1"
    apply_method = "immediate"
  }

  tags = {
    Name = "${local.name_prefix}-mysql84"
  }
}

resource "aws_db_instance" "main" {
  identifier     = "${local.name_prefix}-db"
  engine         = "mysql"
  engine_version = var.rds_engine_version
  instance_class = var.rds_instance_class
  db_name        = var.rds_database_name
  username       = var.rds_master_username
  port           = 3306

  db_subnet_group_name   = aws_db_subnet_group.main.name
  parameter_group_name   = aws_db_parameter_group.mysql.name
  vpc_security_group_ids = [aws_security_group.rds.id]

  allocated_storage     = var.rds_allocated_storage
  storage_type          = "gp3"
  storage_encrypted     = true
  max_allocated_storage = 0
  multi_az              = false
  publicly_accessible   = true

  manage_master_user_password = true
  backup_retention_period     = 7
  deletion_protection         = var.rds_deletion_protection
  skip_final_snapshot         = false
  final_snapshot_identifier   = coalesce(var.rds_final_snapshot_identifier, "${local.name_prefix}-db-final")
  copy_tags_to_snapshot       = true
  delete_automated_backups    = false

  monitoring_interval             = 0
  performance_insights_enabled    = false
  enabled_cloudwatch_logs_exports = []
  auto_minor_version_upgrade      = true
  allow_major_version_upgrade     = false
  apply_immediately               = false

  tags = {
    Name = "${local.name_prefix}-db"
  }
}
