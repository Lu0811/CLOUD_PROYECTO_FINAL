output "vpc_id" {
  description = "ID of the project VPC."
  value       = aws_vpc.main.id
}

output "vpc_cidr_block" {
  description = "IPv4 CIDR block of the project VPC."
  value       = aws_vpc.main.cidr_block
}

output "public_subnet_ids" {
  description = "Public subnet IDs keyed by stable identifiers a and b."
  value       = { for key, subnet in aws_subnet.public : key => subnet.id }
}

output "public_route_table_id" {
  description = "ID of the route table shared by the public subnets."
  value       = aws_route_table.public.id
}

output "internet_gateway_id" {
  description = "ID of the Internet Gateway attached to the project VPC."
  value       = aws_internet_gateway.main.id
}

output "rds_identifier" {
  description = "Identifier of the development RDS MySQL instance."
  value       = aws_db_instance.main.identifier
}

output "rds_endpoint" {
  description = "RDS DNS endpoint including the MySQL port."
  value       = aws_db_instance.main.endpoint
}

output "rds_address" {
  description = "RDS DNS hostname for TLS hostname verification."
  value       = aws_db_instance.main.address
}

output "rds_port" {
  description = "MySQL listener port."
  value       = aws_db_instance.main.port
}

output "rds_database_name" {
  description = "Initial application database name; no SQL schema is imported by Terraform."
  value       = aws_db_instance.main.db_name
}

output "rds_security_group_id" {
  description = "Security Group ID restricting MySQL access to the developer."
  value       = aws_security_group.rds.id
}

output "rds_master_secret_arn" {
  description = "ARN of the RDS-managed Secrets Manager secret; no secret value is read by Terraform."
  value       = aws_db_instance.main.master_user_secret[0].secret_arn
}

output "app_instance_id" {
  description = "SSM target for shell access and port forwarding."
  value       = try(aws_instance.app[0].id, null)
}

output "backend_secret_arn" {
  description = "Secret identifier only; value managed outside Terraform."
  value       = aws_secretsmanager_secret.backend.arn
}

output "artifacts_bucket" {
  description = "Private bucket for backend release artifacts."
  value       = aws_s3_bucket.artifacts.id
}

output "app_elastic_ip" {
  description = "Stable public IPv4 assigned to the existing EC2 instance."
  value       = try(aws_eip.app[0].public_ip, null)
}

output "app_public_url" {
  description = "Public URL; usable after deploying frontend and issuing its IP certificate."
  value       = try("https://${aws_eip.app[0].public_ip}", null)
}
