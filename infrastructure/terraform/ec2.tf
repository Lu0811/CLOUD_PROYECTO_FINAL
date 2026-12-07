data "aws_ssm_parameter" "al2023_arm64" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64"
}

resource "aws_instance" "app" {
  count                       = local.ec2_present ? 1 : 0
  ami                         = data.aws_ssm_parameter.al2023_arm64.value
  instance_type               = "t4g.small"
  subnet_id                   = aws_subnet.public["a"].id
  associate_public_ip_address = true
  vpc_security_group_ids      = [aws_security_group.app[0].id]
  iam_instance_profile        = aws_iam_instance_profile.app[0].name
  monitoring                  = false
  user_data                   = file("${path.module}/scripts/bootstrap.sh")
  user_data_replace_on_change = false

  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
    instance_metadata_tags      = "disabled"
  }

  root_block_device {
    volume_type           = "gp3"
    volume_size           = 20
    encrypted             = true
    delete_on_termination = true
  }

  credit_specification {
    cpu_credits = "standard"
  }

  lifecycle {
    ignore_changes = [ami]
  }

  depends_on = [aws_route.public_internet, aws_iam_role_policy_attachment.ssm[0]]
  tags       = { Name = "${local.name_prefix}-app" }
}
