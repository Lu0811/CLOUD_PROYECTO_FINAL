# Stage 5.1 only: no consumer mapping, VPC networking, SNS or EventBridge yet.
resource "aws_secretsmanager_secret" "fog_auth" {
  name                    = "${local.name_prefix}/fog-auth"
  recovery_window_in_days = 7
  description             = "Fog hashed node registry only; provision value outside Terraform."
}
resource "aws_sqs_queue" "fog_dlq" {
  visibility_timeout_seconds = 180
  name                       = "${local.name_prefix}-fog-dlq"
  message_retention_seconds  = 1209600
  sqs_managed_sse_enabled    = true
}
resource "aws_sqs_queue" "fog_ingestion" {
  name                       = "${local.name_prefix}-fog-ingestion"
  visibility_timeout_seconds = var.fog_queue_visibility_seconds
  message_retention_seconds  = 345600
  max_message_size           = 1048576
  sqs_managed_sse_enabled    = true
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.fog_dlq.arn, maxReceiveCount = 5 })
}
resource "aws_sqs_queue_redrive_allow_policy" "fog" {
  queue_url            = aws_sqs_queue.fog_dlq.id
  redrive_allow_policy = jsonencode({ redrivePermission = "byQueue", sourceQueueArns = [aws_sqs_queue.fog_ingestion.arn] })
}
resource "aws_cloudwatch_log_group" "fog_ingestion" {
  name              = "/aws/lambda/${local.name_prefix}-fog-ingestion"
  retention_in_days = 7
}
resource "aws_iam_role" "fog_ingestion" {
  name               = "${local.name_prefix}-fog-ingestion"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy" "fog_ingestion" {
  role = aws_iam_role.fog_ingestion.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["sqs:SendMessage"], Resource = aws_sqs_queue.fog_ingestion.arn },
    { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = aws_secretsmanager_secret.fog_auth.arn },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.fog_ingestion.arn}:*" }
  ] })
}
resource "aws_lambda_function" "fog_ingestion" {
  function_name    = "${local.name_prefix}-fog-ingestion"
  role             = aws_iam_role.fog_ingestion.arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "serverless/ingestion/src/index.handler"
  filename         = "${path.module}/../../serverless/build/ingestion.zip"
  source_code_hash = filebase64sha256("${path.module}/../../serverless/build/ingestion.zip")
  memory_size      = 128
  timeout          = 28
  environment {
    variables = {
      FOG_INGESTION_ENABLED          = tostring(var.fog_ingestion_enabled)
      FOG_PHYSICAL_INGESTION_ENABLED = tostring(var.fog_physical_ingestion_enabled)
      FOG_AUTH_SECRET_ARN            = aws_secretsmanager_secret.fog_auth.arn
      INGESTION_QUEUE_URL            = aws_sqs_queue.fog_ingestion.url
    }
  }
  depends_on = [aws_iam_role_policy.fog_ingestion]
}
resource "aws_apigatewayv2_api" "fog" {
  name          = "${local.name_prefix}-fog"
  protocol_type = "HTTP"
}
resource "aws_apigatewayv2_integration" "fog" {
  api_id                 = aws_apigatewayv2_api.fog.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.fog_ingestion.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 29000
}
resource "aws_apigatewayv2_route" "fog" {
  api_id    = aws_apigatewayv2_api.fog.id
  route_key = "POST /api/fog/v1/events/batch"
  target    = "integrations/${aws_apigatewayv2_integration.fog.id}"
}
resource "aws_apigatewayv2_stage" "fog" {
  api_id      = aws_apigatewayv2_api.fog.id
  name        = "$default"
  auto_deploy = true
  default_route_settings {
    throttling_burst_limit = var.fog_api_burst
    throttling_rate_limit  = var.fog_api_rate
  }
}
resource "aws_lambda_permission" "fog_api" {
  statement_id   = "AllowFogHttpApi"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.fog_ingestion.function_name
  principal      = "apigateway.amazonaws.com"
  source_account = data.aws_caller_identity.current.account_id
  source_arn     = "${aws_apigatewayv2_api.fog.execution_arn}/*/POST/api/fog/v1/events/batch"
}
output "fog_ingestion_url" {
  value = "${aws_apigatewayv2_api.fog.api_endpoint}/api/fog/v1/events/batch"
}
output "fog_queue_arn" {
  value = aws_sqs_queue.fog_ingestion.arn
}
output "fog_queue_url" {
  value = aws_sqs_queue.fog_ingestion.url
}
output "fog_dlq_arn" {
  value = aws_sqs_queue.fog_dlq.arn
}
output "fog_auth_secret_arn" {
  value = aws_secretsmanager_secret.fog_auth.arn
}

output "fog_dlq_url" {
  value = aws_sqs_queue.fog_dlq.url
}
