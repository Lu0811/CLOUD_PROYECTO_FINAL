resource "aws_iam_role" "app" {
  count = local.ec2_present ? 1 : 0
  name  = "${local.name_prefix}-app"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "ssm" {
  count      = local.ec2_present ? 1 : 0
  role       = aws_iam_role.app[0].name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "backend" {
  count = local.ec2_present ? 1 : 0
  name  = "backend-runtime"
  role  = aws_iam_role.app[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["secretsmanager:GetSecretValue"]
        Resource = aws_secretsmanager_secret.backend.arn
      },
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject"]
        Resource = ["${aws_s3_bucket.artifacts.arn}/backend/*", "${aws_s3_bucket.artifacts.arn}/frontend/*"]
      }
    ]
  })
}

resource "aws_iam_instance_profile" "app" {
  count = local.ec2_present ? 1 : 0
  name  = "${local.name_prefix}-app"
  role  = aws_iam_role.app[0].name
}
