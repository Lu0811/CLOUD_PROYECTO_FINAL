#!/bin/bash
set -euo pipefail
release=$1
[[ "$release" =~ ^/opt/hr-project/frontend-releases/[a-f0-9]{64}$ ]]
exec 9>/run/lock/hr-project-frontend-deploy.lock
flock -n 9 || { echo 'Another frontend deployment is running.' >&2; exit 1; }
id hr-frontend >/dev/null 2>&1 || useradd --system --home-dir /var/cache/hr-project-frontend --shell /sbin/nologin hr-frontend
install -d -m 0750 -o hr-frontend -g hr-frontend /var/cache/hr-project-frontend
install -d -m 0700 -o hr-frontend -g hr-frontend /var/cache/hr-frontend-npm
# The root gp3 EBS volume is encrypted. This temporary swap is removed after build.
swap_file=/var/lib/hr-project-build.swap
cleanup_swap() {
  if [[ -f "$swap_file" ]]; then swapoff "$swap_file"; rm -f "$swap_file"; fi
}
trap cleanup_swap EXIT
if [[ $(awk '/SwapTotal/ {print $2}' /proc/meminfo) == 0 ]]; then
  fallocate -l 2G "$swap_file"
  chmod 0600 "$swap_file"
  mkswap "$swap_file" >/dev/null
  swapon "$swap_file"
fi
cd "$release"
chown -R hr-frontend:hr-frontend "$release"
runuser -u hr-frontend -- /usr/bin/npm-24 ci --include=dev --no-audit --no-fund --cache /var/cache/hr-frontend-npm
runuser -u hr-frontend -- env NODE_ENV=production DEPLOY_MODE=cloud NEXT_PUBLIC_API_URL=/api \
  BACKEND_URL=http://127.0.0.1:3001 NEXT_TELEMETRY_DISABLED=1 \
  NODE_OPTIONS=--max-old-space-size=1024 /usr/bin/npm-24 run build
runuser -u hr-frontend -- /usr/bin/npm-24 prune --omit=dev --ignore-scripts --no-audit --no-fund --cache /var/cache/hr-frontend-npm
rm -rf .next/cache
ln -s /var/cache/hr-project-frontend .next/cache
chown -R root:root "$release"
chmod -R go-w "$release"
previous=$(readlink -f /opt/hr-project/frontend-current || true)
unit=/etc/systemd/system/hr-project-frontend.service
if [[ -f "$unit" ]]; then cp -p "$unit" "$unit.rollback"; fi
rollback() {
  if [[ -n "$previous" && "$previous" != "$release" ]]; then
    ln -sfn "$previous" /opt/hr-project/frontend-current.rollback
    mv -Tf /opt/hr-project/frontend-current.rollback /opt/hr-project/frontend-current
    if [[ -f "$unit.rollback" ]]; then mv -f "$unit.rollback" "$unit"; fi
    systemctl daemon-reload
    systemctl restart hr-project-frontend
  else
    systemctl stop hr-project-frontend || true
  fi
}
ln -sfn "$release" /opt/hr-project/frontend-current.next
mv -Tf /opt/hr-project/frontend-current.next /opt/hr-project/frontend-current
install -m 0644 "$release/deploy/ec2/hr-project-frontend.service" "$unit"
systemctl daemon-reload
systemctl enable hr-project-frontend
if ! systemctl restart hr-project-frontend; then rollback; exit 1; fi
for attempt in {1..40}; do
  if curl --fail --silent http://127.0.0.1:3000/ >/dev/null; then
    rm -f "$unit.rollback"
    echo 'Next.js production release healthy; backend was not restarted.'
    exit 0
  fi
  sleep 2
done
rollback
echo 'Frontend health failed; previous release restored when available.' >&2
exit 1
