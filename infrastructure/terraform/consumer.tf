variable "fog_consumer_enabled" {
  type    = bool
  default = false
}
variable "fog_private_subnet_cidrs" {
  type    = map(string)
  default = { a = "10.0.11.0/24", b = "10.0.12.0/24" }
  validation {
    condition     = length(var.fog_private_subnet_cidrs) == 2 && alltrue([for key in keys(var.fog_private_subnet_cidrs) : contains(["a", "b"], key)]) && length(distinct(values(var.fog_private_subnet_cidrs))) == 2 && alltrue([for value in values(var.fog_private_subnet_cidrs) : can(cidrnetmask(value))])
    error_message = "Provide two distinct valid private CIDRs keyed a and b; verify no overlap with existing subnets before deployment."
  }
}
resource "aws_subnet" "fog_private" {
  for_each                = var.fog_private_subnet_cidrs
  vpc_id                  = aws_vpc.main.id
  cidr_block              = each.value
  availability_zone       = var.availability_zones[each.key]
  map_public_ip_on_launch = false
  tags                    = { Name = "${local.name_prefix}-fog-private-${each.key}" }
}
resource "aws_route_table" "fog_private" {
  vpc_id = aws_vpc.main.id
}
resource "aws_route_table_association" "fog_private" {
  for_each       = aws_subnet.fog_private
  subnet_id      = each.value.id
  route_table_id = aws_route_table.fog_private.id
}
resource "aws_security_group" "fog_consumer" {
  name   = "${local.name_prefix}-fog-consumer"
  vpc_id = aws_vpc.main.id
}
resource "aws_security_group" "fog_secrets_endpoint" {
  name   = "${local.name_prefix}-fog-secrets-endpoint"
  vpc_id = aws_vpc.main.id
}
resource "aws_vpc_security_group_egress_rule" "fog_mysql" {
  security_group_id            = aws_security_group.fog_consumer.id
  referenced_security_group_id = aws_security_group.rds.id
  ip_protocol                  = "tcp"
  from_port                    = 3306
  to_port                      = 3306
}
resource "aws_vpc_security_group_ingress_rule" "fog_mysql" {
  security_group_id            = aws_security_group.rds.id
  referenced_security_group_id = aws_security_group.fog_consumer.id
  ip_protocol                  = "tcp"
  from_port                    = 3306
  to_port                      = 3306
}
resource "aws_vpc_security_group_egress_rule" "fog_secrets" {
  security_group_id            = aws_security_group.fog_consumer.id
  referenced_security_group_id = aws_security_group.fog_secrets_endpoint.id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}
resource "aws_vpc_security_group_ingress_rule" "fog_secrets" {
  security_group_id            = aws_security_group.fog_secrets_endpoint.id
  referenced_security_group_id = aws_security_group.fog_consumer.id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}
# Private DNS affects existing VPC clients too: preserve EC2's current secret access.
resource "aws_vpc_security_group_ingress_rule" "fog_secrets_app" {
  count                        = local.ec2_present ? 1 : 0
  security_group_id            = aws_security_group.fog_secrets_endpoint.id
  referenced_security_group_id = aws_security_group.app[0].id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}
resource "aws_secretsmanager_secret" "fog_database" {
  name                    = "${local.name_prefix}/fog-database"
  recovery_window_in_days = 7
}
resource "aws_vpc_endpoint" "fog_secrets" {
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${var.aws_region}.secretsmanager"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true
  subnet_ids          = [aws_subnet.fog_private["a"].id]
  security_group_ids  = [aws_security_group.fog_secrets_endpoint.id]
  policy              = jsonencode({ Version = "2012-10-17", Statement = concat([{ Effect = "Allow", Principal = "*", Action = "secretsmanager:GetSecretValue", Resource = aws_secretsmanager_secret.fog_database.arn, Condition = { ArnEquals = { "aws:PrincipalArn" = concat([aws_iam_role.fog_consumer.arn], [for role in aws_iam_role.fog_automation : role.arn]) } } }], [{ Effect = "Allow", Principal = "*", Action = "secretsmanager:GetSecretValue", Resource = aws_secretsmanager_secret.fog_auth.arn, Condition = { ArnEquals = { "aws:PrincipalArn" = [aws_iam_role.fog_consumer.arn, aws_iam_role.fog_automation["reconciliation"].arn] } } }], local.ec2_present ? [{ Effect = "Allow", Principal = "*", Action = "secretsmanager:GetSecretValue", Resource = aws_secretsmanager_secret.backend.arn, Condition = { ArnEquals = { "aws:PrincipalArn" = aws_iam_role.app[0].arn } } }] : [], local.containers_prepare ? [{ Effect = "Allow", Principal = "*", Action = "secretsmanager:GetSecretValue", Resource = [aws_secretsmanager_secret.backend.arn, aws_secretsmanager_secret.containers_registry[0].arn], Condition = { ArnEquals = { "aws:PrincipalArn" = aws_iam_role.containers_execution["backend"].arn } } }] : []) })
}
resource "aws_cloudwatch_log_group" "fog_consumer" {
  name              = "/aws/lambda/${local.name_prefix}-fog-consumer"
  retention_in_days = 7
}
resource "aws_iam_role" "fog_consumer" {
  name               = "${local.name_prefix}-fog-consumer"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy" "fog_consumer" {
  role = aws_iam_role.fog_consumer.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = aws_sqs_queue.fog_ingestion.arn },
    { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [aws_secretsmanager_secret.fog_database.arn, aws_secretsmanager_secret.fog_auth.arn] },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.fog_consumer.arn}:*" },
    { Effect = "Allow", Action = ["ec2:DescribeNetworkInterfaces", "ec2:DescribeSubnets"], Resource = "*" },
    { Effect = "Allow", Action = ["ec2:CreateNetworkInterface"], Resource = "*" },
    { Effect = "Allow", Action = ["ec2:DeleteNetworkInterface", "ec2:AssignPrivateIpAddresses", "ec2:UnassignPrivateIpAddresses"], Resource = "*" }
  ] })
}
resource "aws_lambda_function" "fog_consumer" {
  function_name                  = "${local.name_prefix}-fog-consumer"
  role                           = aws_iam_role.fog_consumer.arn
  runtime                        = "nodejs24.x"
  architectures                  = ["arm64"]
  handler                        = "serverless/consumer/src/index.handler"
  filename                       = "${path.module}/../../serverless/build/consumer.zip"
  source_code_hash               = filebase64sha256("${path.module}/../../serverless/build/consumer.zip")
  memory_size                    = 128
  timeout                        = 30
  reserved_concurrent_executions = var.fog_use_reserved_concurrency ? 2 : -1
  vpc_config {
    subnet_ids         = [for subnet in aws_subnet.fog_private : subnet.id]
    security_group_ids = [aws_security_group.fog_consumer.id]
  }
  environment {
    variables = {
      FOG_DB_SECRET_ARN               = aws_secretsmanager_secret.fog_database.arn
      FOG_AUTH_SECRET_ARN             = aws_secretsmanager_secret.fog_auth.arn
      FOG_INGESTION_QUEUE_ARN         = aws_sqs_queue.fog_ingestion.arn
      FOG_PHYSICAL_PROCESSING_ENABLED = tostring(var.fog_physical_processing_enabled)
      RDS_HOST                        = aws_db_instance.main.address
      RDS_DATABASE                    = var.rds_database_name
    }
  }
  depends_on = [aws_iam_role_policy.fog_consumer, aws_vpc_endpoint.fog_secrets]
}
resource "aws_lambda_event_source_mapping" "fog_consumer" {
  event_source_arn                   = aws_sqs_queue.fog_ingestion.arn
  function_name                      = aws_lambda_function.fog_consumer.arn
  enabled                            = var.fog_consumer_enabled
  batch_size                         = 10
  maximum_batching_window_in_seconds = 0
  function_response_types            = ["ReportBatchItemFailures"]
  scaling_config {
    maximum_concurrency = 2
  }
}
output "fog_consumer_name" {
  value = aws_lambda_function.fog_consumer.function_name
}
output "fog_database_secret_arn" {
  value = aws_secretsmanager_secret.fog_database.arn
}

variable "fog_use_reserved_concurrency" {
  type        = bool
  default     = false
  description = "Enable only with sufficient regional Lambda quota to retain AWS's unreserved pool. SQS mappings still cap concurrency at two."
}
