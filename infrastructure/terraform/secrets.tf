# Secret values are populated outside Terraform, never stored in State or user_data.
resource "aws_secretsmanager_secret" "backend" {
  name                    = "${local.name_prefix}/backend"
  description             = "Application DATABASE_URL and JWT_SECRET; rrhh_app only."
  recovery_window_in_days = 7
}
