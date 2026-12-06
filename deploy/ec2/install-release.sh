#!/bin/bash
set -euo pipefail
# Executed as root through SSM, after the private artifact has been downloaded.
release=$1
region=$2
secret_arn=$3
rds_host=$4
[[ "$release" =~ ^/opt/hr-project/releases/[a-f0-9]{64}$ ]]
[[ "$region" =~ ^[a-z0-9-]+$ ]]
[[ "$secret_arn" =~ ^arn:aws:secretsmanager:[a-z0-9-]+:[0-9]{12}:secret:[a-zA-Z0-9/_-]+$ ]]
[[ "$rds_host" =~ ^[a-zA-Z0-9.-]+\.rds\.amazonaws\.com$ ]]
cloud-init status --wait >/dev/null
cd "$release/backend"
# Install on ARM64 Linux; never copy a developer's node_modules.
chown -R hr-project:hr-project "$release"
install -d -m 0700 -o hr-project -g hr-project /var/cache/hr-project-npm
runuser -u hr-project -- /usr/bin/npm-24 ci --omit=dev --no-audit --no-fund --cache /var/cache/hr-project-npm
chown -R root:root "$release"
chmod -R go-w "$release"
printf 'AWS_REGION=%s\nBACKEND_SECRET_ARN=%s\nRDS_HOST=%s\n' "$region" "$secret_arn" "$rds_host" > /etc/hr-project/runtime.env
chmod 0640 /etc/hr-project/runtime.env
chown root:hr-project /etc/hr-project/runtime.env
previous=$(readlink -f /opt/hr-project/current || true)
ln -sfn "$release" /opt/hr-project/current.next
mv -Tf /opt/hr-project/current.next /opt/hr-project/current
install -m 0644 "$release/deploy/ec2/hr-project-backend.service" /etc/systemd/system/hr-project-backend.service
install -m 0644 "$release/deploy/ec2/nginx.conf" /etc/nginx/nginx.conf
nginx -t
systemctl daemon-reload
systemctl enable hr-project-backend nginx
systemctl restart hr-project-backend nginx
for attempt in {1..30}; do
  if curl --fail --silent http://127.0.0.1:8080/api/health >/dev/null; then
    echo 'Release healthy through Nginx.'
    exit 0
  fi
  sleep 2
done
if [[ -n "$previous" && "$previous" != "$release" ]]; then
  ln -sfn "$previous" /opt/hr-project/current
  systemctl restart hr-project-backend
fi
echo 'Release health check failed.' >&2
exit 1
