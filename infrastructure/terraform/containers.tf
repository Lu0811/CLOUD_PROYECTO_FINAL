variable "containers_phase" {
  description = "ecr: repositories only; prepare: infrastructure without tasks; active: verified images and prerequisites required."
  type        = string
  default     = "ecr"
  validation {
    condition     = contains(["ecr", "prepare", "active"], var.containers_phase)
    error_message = "Use ecr, prepare or active."
  }
}
variable "containers_images" {
  description = "Immutable image digests, supplied only after authorized publication."
  type        = map(string)
  default     = {}
}
variable "containers_certificate_arn" {
  type    = string
  default = null
}
variable "containers_origin" {
  description = "Validated HTTPS browser origin matching the ALB certificate and DNS."
  type        = string
  default     = ""
}
variable "containers_backend_ready" {
  description = "Explicit confirmation of migration 014, runtime secret string registry and verified RDS TLS."
  type        = bool
  default     = false
}
locals {
  containers_prepare = var.containers_phase != "ecr"
  containers_active  = var.containers_phase == "active"
  containers_services = { frontend = { port = 3000, health = "/healthz", cpu = 256, memory = 512 }, backend = { port = 3001, health = "/api/ready", cpu = 256, memory = 512 }
  }
  containers_enabled = local.containers_prepare ? local.containers_services : {}
  containers_running = local.containers_active ? local.containers_services : {}
}
resource "aws_ecr_repository" "containers" {
  for_each             = local.containers_services
  name                 = "${local.name_prefix}-${each.key}"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = false
  image_scanning_configuration {
    scan_on_push = true
  }
  encryption_configuration {
    encryption_type = "AES256"
  }
}
resource "aws_ecr_lifecycle_policy" "containers" {
  for_each   = aws_ecr_repository.containers
  repository = each.value.name
  # Tagged releases are retained for rollback. Only orphaned layers expire.
  policy = jsonencode({ rules = [{ rulePriority = 1, description = "Expire untagged images after 7 days", selection = { tagStatus = "untagged", countType = "sinceImagePushed", countUnit = "days", countNumber = 7 }, action = { type = "expire" } }] })
}
resource "aws_ecs_cluster" "containers" {
  count = local.containers_prepare ? 1 : 0
  name  = "${local.name_prefix}-containers"
  setting {
    name  = "containerInsights"
    value = "disabled"
  }
}
resource "aws_cloudwatch_log_group" "containers" {
  for_each          = local.containers_enabled
  name              = "/ecs/${local.name_prefix}/${each.key}"
  retention_in_days = 7
}
resource "aws_security_group" "containers_alb" {
  count  = local.containers_prepare ? 1 : 0
  name   = "${local.name_prefix}-containers-alb"
  vpc_id = aws_vpc.main.id
}
resource "aws_security_group" "containers" {
  for_each = local.containers_enabled
  name     = "${local.name_prefix}-${each.key}-task"
  vpc_id   = aws_vpc.main.id
}
resource "aws_vpc_security_group_ingress_rule" "containers_https" {
  count             = local.containers_prepare && !var.containers_cloudfront ? 1 : 0
  security_group_id = aws_security_group.containers_alb[0].id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}
resource "aws_vpc_security_group_ingress_rule" "containers_http" {
  count             = local.containers_prepare && !var.containers_cloudfront ? 1 : 0
  security_group_id = aws_security_group.containers_alb[0].id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
}
resource "aws_vpc_security_group_ingress_rule" "containers_task" {
  for_each                     = local.containers_enabled
  security_group_id            = aws_security_group.containers[each.key].id
  referenced_security_group_id = aws_security_group.containers_alb[0].id
  ip_protocol                  = "tcp"
  from_port                    = each.value.port
  to_port                      = each.value.port
}
resource "aws_vpc_security_group_egress_rule" "containers_alb" {
  for_each                     = local.containers_enabled
  security_group_id            = aws_security_group.containers_alb[0].id
  referenced_security_group_id = aws_security_group.containers[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = each.value.port
  to_port                      = each.value.port
}
resource "aws_vpc_security_group_egress_rule" "containers_https" {
  for_each          = local.containers_enabled
  security_group_id = aws_security_group.containers[each.key].id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}
resource "aws_vpc_security_group_egress_rule" "containers_mysql" {
  count                        = local.containers_prepare ? 1 : 0
  security_group_id            = aws_security_group.containers["backend"].id
  referenced_security_group_id = aws_security_group.rds.id
  ip_protocol                  = "tcp"
  from_port                    = 3306
  to_port                      = 3306
}
resource "aws_vpc_security_group_ingress_rule" "containers_mysql" {
  count                        = local.containers_prepare ? 1 : 0
  security_group_id            = aws_security_group.rds.id
  referenced_security_group_id = aws_security_group.containers["backend"].id
  ip_protocol                  = "tcp"
  from_port                    = 3306
  to_port                      = 3306
}
resource "aws_vpc_security_group_ingress_rule" "containers_proxy" {
  count                        = local.containers_prepare ? 1 : 0
  security_group_id            = aws_security_group.containers["backend"].id
  referenced_security_group_id = aws_security_group.containers["frontend"].id
  ip_protocol                  = "tcp"
  from_port                    = 3001
  to_port                      = 3001
}
resource "aws_vpc_security_group_egress_rule" "containers_proxy" {
  count                        = local.containers_prepare ? 1 : 0
  security_group_id            = aws_security_group.containers["frontend"].id
  referenced_security_group_id = aws_security_group.containers["backend"].id
  ip_protocol                  = "tcp"
  from_port                    = 3001
  to_port                      = 3001
}
resource "aws_vpc_security_group_ingress_rule" "containers_secrets" {
  count                        = local.containers_prepare ? 1 : 0
  security_group_id            = aws_security_group.fog_secrets_endpoint.id
  referenced_security_group_id = aws_security_group.containers["backend"].id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}
resource "aws_secretsmanager_secret" "containers_registry" {
  count                   = local.containers_prepare ? 1 : 0
  name                    = "${local.name_prefix}/containers-registry"
  description             = "JSON object with string field FOG_INGESTION_NODE_AUTH_JSON; populated outside Terraform."
  recovery_window_in_days = 7
}
resource "aws_iam_role" "containers_execution" {
  for_each           = local.containers_enabled
  name               = "${local.name_prefix}-${each.key}-execution"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole", Condition = { StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id }, ArnLike = { "aws:SourceArn" = "arn:aws:ecs:${var.aws_region}:${data.aws_caller_identity.current.account_id}:*" } } }] })
}
resource "aws_iam_role_policy" "containers_execution" {
  for_each = local.containers_enabled
  role     = aws_iam_role.containers_execution[each.key].id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat([
    { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
    { Effect = "Allow", Action = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"], Resource = aws_ecr_repository.containers[each.key].arn },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.containers[each.key].arn}:*"
    }
  ], each.key == "backend" ? [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [aws_secretsmanager_secret.backend.arn, aws_secretsmanager_secret.containers_registry[0].arn] }] : []) })
}
resource "aws_iam_role" "containers_task" {
  for_each           = local.containers_enabled
  name               = "${local.name_prefix}-${each.key}-task"
  assume_role_policy = aws_iam_role.containers_execution[each.key].assume_role_policy
}
resource "aws_iam_role_policy" "containers_metrics" {
  count  = local.containers_prepare ? 1 : 0
  role   = aws_iam_role.containers_task["backend"].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["sqs:GetQueueAttributes"], Resource = [aws_sqs_queue.fog_ingestion.arn, aws_sqs_queue.fog_dlq.arn] }] })
}
resource "aws_lb" "containers" {
  count                      = local.containers_prepare ? 1 : 0
  name                       = "${local.name_prefix}-containers"
  internal                   = var.containers_cloudfront
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.containers_alb[0].id]
  subnets                    = var.containers_cloudfront ? [for subnet in aws_subnet.fog_private : subnet.id] : [for subnet in aws_subnet.public : subnet.id]
  drop_invalid_header_fields = true
}
resource "aws_lb_target_group" "containers" {
  for_each             = local.containers_enabled
  name                 = "${local.name_prefix}-${each.key}"
  vpc_id               = aws_vpc.main.id
  port                 = each.value.port
  protocol             = "HTTP"
  target_type          = "ip"
  deregistration_delay = 30
  health_check {
    path                = each.value.health
    matcher             = "200"
    interval            = 30
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}
resource "aws_lb_listener" "containers_http" {
  count             = local.containers_prepare ? 1 : 0
  load_balancer_arn = aws_lb.containers[0].arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type             = var.containers_cloudfront ? "forward" : "redirect"
    target_group_arn = var.containers_cloudfront ? aws_lb_target_group.containers["frontend"].arn : null
    dynamic "redirect" {
      for_each = var.containers_cloudfront ? [] : [1]
      content {
        port        = "443"
        protocol    = "HTTPS"
        status_code = "HTTP_301"
      }
    }
  }
}
resource "aws_lb_listener" "containers_https" {
  count             = local.containers_prepare && local.containers_https_enabled ? 1 : 0
  load_balancer_arn = aws_lb.containers[0].arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = local.containers_tls_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.containers["frontend"].arn
  }
}
resource "aws_lb_listener_rule" "containers_api" {
  count        = length(aws_lb_listener.containers_https)
  listener_arn = aws_lb_listener.containers_https[0].arn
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
resource "aws_ecs_task_definition" "containers" {
  for_each                 = local.containers_running
  family                   = "${local.name_prefix}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = each.value.cpu
  memory                   = each.value.memory
  execution_role_arn       = aws_iam_role.containers_execution[each.key].arn
  task_role_arn            = aws_iam_role.containers_task[each.key].arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([{ name = each.key, image = "${aws_ecr_repository.containers[each.key].repository_url}@${lookup(var.containers_images, each.key, "sha256:missing")}", essential = true, user = "1000", stopTimeout = 30, linuxParameters = { capabilities = { add = [], drop = ["ALL"] } },
    portMappings = [{ containerPort = each.value.port, hostPort = each.value.port, protocol = "tcp" }], mountPoints = [], volumesFrom = [], systemControls = [],
    healthCheck  = { command = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:${each.value.port}${each.value.health}').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))\""], interval = 30, timeout = 5, retries = 3, startPeriod = 60 },
    environment  = [for k, v in merge({ NODE_ENV = "production", DEPLOY_MODE = "cloud", TZ = "America/Lima" }, each.key == "backend" ? { HOST = "0.0.0.0", PORT = "3001", FRONTEND_URL = local.containers_public_origin, TRUST_CLOUDFRONT = tostring(var.containers_cloudfront), TRUST_PROXY = join(",", concat(values(var.public_subnet_cidrs), values(var.fog_private_subnet_cidrs))), DB_POOL_SIZE = "5", DB_SSL_CA_PATH = "/app/certs/rds-global-bundle.crt", FOG_INGESTION_ENABLED = "false", FOG_MONITORING_ENABLED = "true", FOG_MAIN_QUEUE_URL = aws_sqs_queue.fog_ingestion.url, FOG_DLQ_QUEUE_URL = aws_sqs_queue.fog_dlq.url, AWS_REGION = var.aws_region } : { WEB_HOST = "0.0.0.0", WEB_PORT = "3000", WEB_TRUST_PROXY = join(",", concat(values(var.public_subnet_cidrs), values(var.fog_private_subnet_cidrs))), BACKEND_URL = local.containers_public_origin, TRUST_CLOUDFRONT = tostring(var.containers_cloudfront) }) : { name = k, value = v }],
    secrets      = each.key == "backend" ? [for k, arn in { DATABASE_URL = "${aws_secretsmanager_secret.backend.arn}:DATABASE_URL::", JWT_SECRET = "${aws_secretsmanager_secret.backend.arn}:JWT_SECRET::", FOG_INGESTION_NODE_AUTH_JSON = "${aws_secretsmanager_secret.containers_registry[0].arn}:FOG_INGESTION_NODE_AUTH_JSON::" } : { name = k, valueFrom = arn }] : [],
    logConfiguration = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.containers[each.key].name, awslogs-region = var.aws_region, awslogs-stream-prefix = each.key }
    }
  }])
  lifecycle {
    precondition {
      condition     = var.containers_backend_ready && (var.containers_cloudfront || (local.containers_tls_arn != null && can(regex("^https://[^/]+$", var.containers_origin)))) && alltrue([for service in keys(local.containers_services) : can(regex("^sha256:[a-f0-9]{64}$", lookup(var.containers_images, service, "")))])
      error_message = "Activation requires published digests, valid HTTPS origin/certificate and confirmed migration 014/runtime secret/RDS TLS readiness."
    }
  }
}
resource "aws_ecs_service" "containers" {
  for_each                           = local.containers_running
  name                               = each.key
  cluster                            = aws_ecs_cluster.containers[0].id
  task_definition                    = aws_ecs_task_definition.containers[each.key].arn
  force_new_deployment                = each.key == "backend" && var.fog_registry_revision != ""
  triggers                           = each.key == "backend" && var.fog_registry_revision != "" ? { registry_revision = var.fog_registry_revision } : {}
  desired_count                      = 1
  launch_type                        = "FARGATE"
  platform_version                   = "1.4.0"
  health_check_grace_period_seconds  = 90
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = [for subnet in aws_subnet.public : subnet.id]
    security_groups  = [aws_security_group.containers[each.key].id]
    assign_public_ip = true
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.containers[each.key].arn
    container_name   = each.key
    container_port   = each.value.port
  }
  lifecycle {
    ignore_changes = [desired_count]
  }
  depends_on = [aws_lb_listener_rule.containers_edge_api, aws_lb_listener_rule.containers_api, aws_iam_role_policy.containers_execution]
}
resource "aws_appautoscaling_target" "containers" {
  for_each           = local.containers_running
  max_capacity       = 2
  min_capacity       = 1
  resource_id        = "service/${aws_ecs_cluster.containers[0].name}/${aws_ecs_service.containers[each.key].name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}
resource "aws_appautoscaling_policy" "containers" {
  for_each           = local.containers_running
  name               = "${each.key}-cpu"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.containers[each.key].resource_id
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
  target_tracking_scaling_policy_configuration {
    target_value       = 60
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
output "containers_repositories" {
  value = { for k, r in aws_ecr_repository.containers : k => r.repository_url }
}
output "containers_alb_dns" {
  value = try(aws_lb.containers[0].dns_name, null)
}
