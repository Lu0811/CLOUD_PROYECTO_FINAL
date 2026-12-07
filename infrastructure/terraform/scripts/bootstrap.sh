#!/bin/bash
set -euo pipefail
# No credentials or application configuration in cloud-init.
dnf install -y nodejs24 nodejs24-npm nginx tar gzip
id hr-project >/dev/null 2>&1 || useradd --system --home-dir /opt/hr-project --shell /sbin/nologin hr-project
install -d -m 0755 /opt/hr-project/releases /opt/hr-project/certs
install -d -m 0750 -o root -g hr-project /etc/hr-project
curl --fail --silent --show-error --proto '=https' --tlsv1.2 \
  https://truststore.pki.rds.amazonaws.com/us-east-1/us-east-1-bundle.pem \
  -o /opt/hr-project/certs/rds-bundle.pem
chmod 0644 /opt/hr-project/certs/rds-bundle.pem
systemctl enable --now amazon-ssm-agent
# Nginx is started only after its loopback-only configuration is installed.
