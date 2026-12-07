variable "fog_automation_enabled" {
  type    = bool
  default = false
}
variable "fog_dlq_archive_enabled" {
  type    = bool
  default = false
}
variable "fog_reconciliation_schedule" {
  type    = string
  default = "rate(10 minutes)"
}
variable "fog_alert_email" {
  type     = string
  default  = null
  nullable = true
}
variable "fog_monitored_node_ids" {
  type    = list(string)
  default = []
  validation {
    condition     = length(var.fog_monitored_node_ids) <= 100
    error_message = "At most 100 monitored nodes."
  }
}
variable "fog_queue_age_threshold" {
  type    = number
  default = 600
}
resource "aws_sns_topic" "fog_alerts" {
  name = "${local.name_prefix}-fog-alerts"
}
resource "aws_sns_topic_policy" "fog_alerts" {
  arn    = aws_sns_topic.fog_alerts.arn
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "cloudwatch.amazonaws.com" }, Action = "sns:Publish", Resource = aws_sns_topic.fog_alerts.arn, Condition = { StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id }, ArnLike = { "aws:SourceArn" = "arn:aws:cloudwatch:${var.aws_region}:${data.aws_caller_identity.current.account_id}:alarm:${local.name_prefix}-fog-*" } } }] })
}
resource "aws_sns_topic_subscription" "fog_email" {
  count     = var.fog_alert_email == null ? 0 : 1
  topic_arn = aws_sns_topic.fog_alerts.arn
  protocol  = "email"
  endpoint  = var.fog_alert_email
}
resource "aws_iam_role" "fog_automation" {
  for_each           = local.fog_automation_handlers
  name               = "${local.name_prefix}-fog-${each.key}"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
locals {
  fog_automation_handlers = { reconciliation = "reconciliation", dlq = "dlq" }
}
resource "aws_cloudwatch_log_group" "fog_automation" {
  for_each          = local.fog_automation_handlers
  name              = "/aws/lambda/${local.name_prefix}-fog-${each.key}"
  retention_in_days = 7
}
resource "aws_iam_role_policy" "fog_automation" {
  for_each = local.fog_automation_handlers
  role     = aws_iam_role.fog_automation[each.key].id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat(each.key == "dlq" ? [{ Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = aws_sqs_queue.fog_dlq.arn }] : [], [
    { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = aws_secretsmanager_secret.fog_database.arn },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.fog_automation[each.key].arn}:*" },
    { Effect = "Allow", Action = ["ec2:DescribeNetworkInterfaces", "ec2:DescribeSubnets"], Resource = "*" },
    { Effect = "Allow", Action = ["ec2:CreateNetworkInterface"], Resource = "*" },
    { Effect = "Allow", Action = ["ec2:DeleteNetworkInterface", "ec2:AssignPrivateIpAddresses", "ec2:UnassignPrivateIpAddresses"], Resource = "*" }
    ], each.key == "reconciliation" ? [
    { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = aws_secretsmanager_secret.fog_auth.arn }
  ] : []) })
}
resource "aws_lambda_function" "fog_automation" {
  for_each                       = local.fog_automation_handlers
  function_name                  = "${local.name_prefix}-fog-${each.key}"
  role                           = aws_iam_role.fog_automation[each.key].arn
  runtime                        = "nodejs24.x"
  architectures                  = ["arm64"]
  handler                        = "serverless/consumer/src/automation-index.${each.value}"
  filename                       = "${path.module}/../../serverless/build/consumer.zip"
  source_code_hash               = filebase64sha256("${path.module}/../../serverless/build/consumer.zip")
  timeout                        = 30
  memory_size                    = 128
  reserved_concurrent_executions = var.fog_use_reserved_concurrency ? (each.key == "reconciliation" ? 1 : 2) : -1
  vpc_config {
    subnet_ids         = [for s in aws_subnet.fog_private : s.id]
    security_group_ids = [aws_security_group.fog_consumer.id]
  }
  environment {
    variables = merge(each.key == "reconciliation" ? { FOG_AUTH_SECRET_ARN = aws_secretsmanager_secret.fog_auth.arn, FOG_PHYSICAL_PROCESSING_ENABLED = tostring(var.fog_physical_processing_enabled) } : {}, { FOG_DB_SECRET_ARN = aws_secretsmanager_secret.fog_database.arn, RDS_HOST = aws_db_instance.main.address, RDS_DATABASE = var.rds_database_name, FOG_DLQ_ARN = aws_sqs_queue.fog_dlq.arn, FOG_MONITORED_NODE_IDS = jsonencode(var.fog_monitored_node_ids), RECONCILIATION_LIMIT = "50" })
  }
  depends_on = [aws_iam_role_policy.fog_automation]
}
resource "aws_lambda_event_source_mapping" "fog_dlq_archive" {
  event_source_arn        = aws_sqs_queue.fog_dlq.arn
  function_name           = aws_lambda_function.fog_automation["dlq"].arn
  enabled                 = var.fog_dlq_archive_enabled
  batch_size              = 10
  function_response_types = ["ReportBatchItemFailures"]
  scaling_config { maximum_concurrency = 2 }
}
resource "aws_iam_role" "fog_scheduler" {
  name               = "${local.name_prefix}-fog-scheduler"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "scheduler.amazonaws.com" }, Action = "sts:AssumeRole", Condition = { StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id }, ArnEquals = { "aws:SourceArn" = aws_scheduler_schedule_group.fog.arn } } }] })
}
resource "aws_scheduler_schedule_group" "fog" { name = "${local.name_prefix}-fog" }
resource "aws_iam_role_policy" "fog_scheduler" {
  role   = aws_iam_role.fog_scheduler.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "lambda:InvokeFunction", Resource = aws_lambda_function.fog_automation["reconciliation"].arn }] })
}
resource "aws_scheduler_schedule" "fog" {
  name                = "${local.name_prefix}-fog-reconciliation"
  group_name          = aws_scheduler_schedule_group.fog.name
  schedule_expression = var.fog_reconciliation_schedule
  state               = var.fog_automation_enabled ? "ENABLED" : "DISABLED"
  flexible_time_window { mode = "OFF" }
  target {
    arn      = aws_lambda_function.fog_automation["reconciliation"].arn
    role_arn = aws_iam_role.fog_scheduler.arn
    retry_policy {
      maximum_retry_attempts       = 1
      maximum_event_age_in_seconds = 600
    }
  }
  depends_on = [aws_iam_role_policy.fog_scheduler]
}
locals {
  fog_native_alarms = {
    queue_age             = { namespace = "AWS/SQS", metric = "ApproximateAgeOfOldestMessage", dimension = "QueueName", target = aws_sqs_queue.fog_ingestion.name, threshold = var.fog_queue_age_threshold, statistic = "Maximum" },
    dlq_depth             = { namespace = "AWS/SQS", metric = "ApproximateNumberOfMessagesVisible", dimension = "QueueName", target = aws_sqs_queue.fog_dlq.name, threshold = 1, statistic = "Maximum" },
    ingestion_errors      = { namespace = "AWS/Lambda", metric = "Errors", dimension = "FunctionName", target = aws_lambda_function.fog_ingestion.function_name, threshold = 1, statistic = "Sum" },
    consumer_errors       = { namespace = "AWS/Lambda", metric = "Errors", dimension = "FunctionName", target = aws_lambda_function.fog_consumer.function_name, threshold = 1, statistic = "Sum" },
    consumer_throttles    = { namespace = "AWS/Lambda", metric = "Throttles", dimension = "FunctionName", target = aws_lambda_function.fog_consumer.function_name, threshold = 1, statistic = "Sum" },
    dlq_archive_errors    = { namespace = "AWS/Lambda", metric = "Errors", dimension = "FunctionName", target = aws_lambda_function.fog_automation["dlq"].function_name, threshold = 1, statistic = "Sum" }
    reconciliation_errors = { namespace = "AWS/Lambda", metric = "Errors", dimension = "FunctionName", target = aws_lambda_function.fog_automation["reconciliation"].function_name, threshold = 1, statistic = "Sum" }
  }
  fog_log_signals = {
    partial_failure     = { group = aws_cloudwatch_log_group.fog_consumer.name, pattern = "{ $.outcome = \"retry\" }", value = "1" },
    dlq_recorded        = { group = aws_cloudwatch_log_group.fog_automation["dlq"].name, pattern = "{ $.event = \"dlq_archived\" }", value = "1" },
    dlq_archive_failure = { group = aws_cloudwatch_log_group.fog_automation["dlq"].name, pattern = "{ $.event = \"dlq_archive_failed\" }", value = "1" },
    reconciled_failure  = { group = aws_cloudwatch_log_group.fog_automation["reconciliation"].name, pattern = "{ $.event = \"reconciliation_completed\" }", value = "$.failed" }
    stale_nodes         = { group = aws_cloudwatch_log_group.fog_automation["reconciliation"].name, pattern = "{ $.event = \"reconciliation_completed\" }", value = "$.staleNodes" }
  }
}
resource "aws_cloudwatch_metric_alarm" "fog_native" {
  for_each            = local.fog_native_alarms
  alarm_name          = "${local.name_prefix}-fog-${each.key}"
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = { (each.value.dimension) = each.value.target }
  statistic           = each.value.statistic
  period              = 300
  evaluation_periods  = 2
  threshold           = each.value.threshold
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.fog_alerts.arn]
}
resource "aws_cloudwatch_log_metric_filter" "fog" {
  for_each       = local.fog_log_signals
  name           = "${local.name_prefix}-fog-${each.key}"
  log_group_name = each.value.group
  pattern        = each.value.pattern
  metric_transformation {
    name          = each.key
    namespace     = "${local.name_prefix}/FogOperations"
    value         = each.value.value
    default_value = 0
  }
}
resource "aws_cloudwatch_metric_alarm" "fog_signal" {
  for_each            = local.fog_log_signals
  alarm_name          = "${local.name_prefix}-fog-${each.key}"
  namespace           = "${local.name_prefix}/FogOperations"
  metric_name         = each.key
  statistic           = "Maximum"
  period              = 600
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.fog_alerts.arn]
}
output "fog_alert_topic_arn" { value = aws_sns_topic.fog_alerts.arn }

resource "aws_iam_role_policy" "fog_backend_queue_metrics" {
  count  = local.ec2_present ? 1 : 0
  role   = aws_iam_role.app[0].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sqs:GetQueueAttributes", Resource = [aws_sqs_queue.fog_ingestion.arn, aws_sqs_queue.fog_dlq.arn] }] })

}
